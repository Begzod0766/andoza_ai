"""A seller runs one shop and uploads 3D models into the catalog.

A seller is simply a user who owns a shop (``stores.owner_user_id``). Everything
here acts on the caller's own shop and its models only — the shop is looked up
from the caller, never from an id in the request, so there is no id to swap for
someone else's. A new shop and every uploaded model start pending and inactive
and reach the public catalog only once an admin approves them (see
``routers/admin_moderation.py``).
"""
from __future__ import annotations

import hashlib
import uuid as uuid_module
from typing import Literal, get_args

import structlog
from fastapi import APIRouter, Depends, Form, HTTPException, Query, Request, Response, UploadFile, status
from fastapi.concurrency import run_in_threadpool
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import selectinload

from app.i18n import translate_detail
from app.schemas.admin_catalog import FURNITURE_STYLES, ModelYaw
from app.api.v1.deps import CurrentUser, DbSession, registered_user
from app.core.storage import absolute_media_url, storage_key_from, upload_file
from app.database import run_after_commit
from app.core.model_files import MAX_GLB_JSON_BYTES, is_glb_json_too_big, is_glb_with_meshes, model_keys, served_key
from app.services.product_describe_queue import enqueue_describe_after_commit
from app.services.furniture_style_queue import enqueue_style_after_commit
from app.services.model_optimize_queue import enqueue_optimize_after_commit
from app.services.wallpaper_optimize import stored_form
from app.models.furniture import Furniture
from app.models.order import Order
from app.models.store import Store
from app.models.wallpaper import Wallpaper
from app.routers.admin_catalog import (
    _delete_files,
    _delete_files_after_commit,
    _invalidate_after_commit,
)
from app.routers.wallpapers import _EXT_BY_TYPE, _out as _wallpaper_out, read_wallpaper_image
from app.schemas.order import OrderPaymentUpdate, OrderStatusUpdate, SellerOrderOut
from app.services.order_status import SELLER_CAN_CANCEL, change_payment_status, change_status
from app.services.admin_notify import notify_admin
from app.services.push import notify
from app.services.wallpaper_cleanup import CleanupError, clean_wallpaper
from app.services.wallpaper_flatten_queue import auto_flatten_after_commit
from app.services.wallpaper_photo import (
    FlattenUnavailable,
    base_auto,
    measured_auto,
    set_brightness,
    set_flattened,
    suggest_brightness,
)
from app.services.wallpaper_tone import BRIGHTNESS_MAX, BRIGHTNESS_MIN, is_neutral
from app.schemas.wallpaper import WallpaperOut
from app.schemas.seller import (
    FURNITURE_CATEGORIES,
    PLACEMENTS,
    ROOM_TYPES,
    normalize_styles,
    parse_styles_form,
    SellerFurnitureOut,
    SellerFurniturePage,
    SellerFurnitureUpdate,
    SellerStoreOut,
    SellerStoreUpdate,
    StoreApply,
)

logger = structlog.get_logger(__name__)

# Business section: a guest gets registration_required (spec 2026-11-20).
router = APIRouter(prefix="/seller", tags=["seller"], dependencies=[Depends(registered_user("business"))])

_MAX_GLB_BYTES = 50 * 1024 * 1024
_MAX_THUMB_BYTES = 5 * 1024 * 1024
# A seller's queue of unreviewed models is capped, so one account cannot bury
# the moderators in uploads.
_MAX_PENDING_MODELS = 20
# The same for a shop's wallpapers awaiting review.
_MAX_PENDING_WALLPAPERS = 50
# The moderation note of an approved oboy its shop removed. Such a row stays so
# rooms priced with it keep working, which is why the seller cannot delete it,
# swap its image or send it back to review (see _is_hidden_by_shop).
_HIDDEN_BY_SHOP = "Do'kon olib tashladi"
_THUMB_EXT = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}
# What the first bytes of each accepted image must look like (a model is
# checked whole, by is_glb_with_meshes). The browser's filename and
# content-type are the uploader's word; this is the file's.
_THUMB_MAGIC = {"image/jpeg": (b"\xff\xd8\xff",), "image/png": (b"\x89PNG",), "image/webp": (b"RIFF",)}


async def _own_store(db: DbSession, user) -> Store | None:
    return (await db.execute(select(Store).where(Store.owner_user_id == user.id))).scalar_one_or_none()


async def _require_store(db: DbSession, user) -> Store:
    store = await _own_store(db, user)
    if store is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Sizda do'kon yo'q")
    return store


async def _require_approved_store(db: DbSession, user) -> Store:
    store = await _require_store(db, user)
    if store.status != "approved":
        if store.status == "pending":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Do'koningiz hali tasdiqlanmagan",
            )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Do'koningiz rad etilgan",
        )
    return store


def _out(f: Furniture, request: Request) -> SellerFurnitureOut:
    return SellerFurnitureOut(
        id=f.id,
        category=f.category,
        room_type=f.room_type,
        styles=f.styles or [],
        styles_source=f.styles_source,
        placement=f.placement,
        model_yaw=f.model_yaw or 0,  # unset on a row not yet flushed
        name_uz=f.name_uz,
        price_uzs=f.price_uzs,
        glb_url=absolute_media_url(request, served_key(f.glb_key, f.glb_opt_key) if f.glb_key else None),
        thumbnail_url=absolute_media_url(request, f.thumbnail_key),
        footprint_w=float(f.footprint_w) if f.footprint_w is not None else None,
        footprint_d=float(f.footprint_d) if f.footprint_d is not None else None,
        height_cm=float(f.height_cm) if f.height_cm is not None else None,
        is_active=f.is_active,
        status=f.status,
        moderation_note=f.moderation_note,
        created_at=f.created_at,
    )


# --------------------------------------------------------------------------- #
# The shop
# --------------------------------------------------------------------------- #

@router.get(
    "/store",
    response_model=SellerStoreOut | None,
    summary="The caller's own shop, or null if they have none (not yet a seller)",
)
async def get_store(current_user: CurrentUser, db: DbSession) -> Store | None:
    # null, not 404: "no shop yet" is the normal first state of the seller page.
    return await _own_store(db, current_user)


def _store_item(store: Store, resubmit: bool = False) -> dict:
    """What the admin's Telegram message says about a shop application."""
    return {"name": store.name, "district": store.district, "phone": store.phone, "resubmit": resubmit}


@router.post(
    "/store",
    response_model=SellerStoreOut,
    status_code=status.HTTP_201_CREATED,
    summary="Apply to run a shop (waits for an admin)",
)
async def apply_for_store(body: StoreApply, current_user: CurrentUser, db: DbSession) -> Store:
    if await _own_store(db, current_user) is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Sizda allaqachon do'kon bor")
    store = Store(
        name=body.name.strip(),
        district=body.district,
        phone=body.phone,
        telegram=body.telegram,
        address=body.address,
        landmark=body.landmark,
        lat=body.lat,
        lng=body.lng,
        logo_color=body.logo_color,
        owner_user_id=current_user.id,
        partner_tier="standard",
        status="pending",
        is_active=False,
    )
    db.add(store)
    await db.flush()
    await db.refresh(store)
    logger.info("seller_applied", store_id=str(store.id), user_id=str(current_user.id))
    notify_admin(db, "store_application", _store_item(store))
    return store


@router.post(
    "/store/resubmit",
    response_model=SellerStoreOut,
    summary="Send a rejected shop application back for review",
)
async def resubmit_store(current_user: CurrentUser, db: DbSession) -> Store:
    store = await _require_store(db, current_user)
    if store.status != "rejected":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Faqat rad etilgan ariza qayta yuboriladi")
    store.status = "pending"
    store.moderation_note = None
    await db.flush()
    await db.refresh(store)
    notify_admin(db, "store_application", _store_item(store, resubmit=True))
    return store


@router.patch("/store", response_model=SellerStoreOut, summary="Edit the caller's own shop")
async def update_store(body: SellerStoreUpdate, current_user: CurrentUser, db: DbSession) -> Store:
    store = await _require_store(db, current_user)
    changed = []
    for field, value in body.model_dump(exclude_unset=True).items():
        if field == "name" and value is not None:
            value = value.strip()
        if getattr(store, field) != value:
            changed.append(field)
        setattr(store, field, value)
    await db.flush()
    await db.refresh(store)
    if changed:
        notify_admin(db, "store_update", {"store_name": store.name, "fields": changed}, group=str(store.id))
    if store.status == "approved":
        _invalidate_after_commit(db, "stores:")
        _invalidate_after_commit(db, "furniture:")
    return store


# --------------------------------------------------------------------------- #
# The shop's 3D models
# --------------------------------------------------------------------------- #

@router.get("/furniture", response_model=SellerFurniturePage, summary="The caller's own models, every status")
async def list_furniture(
    request: Request,
    current_user: CurrentUser,
    db: DbSession,
    page: int = Query(default=1, ge=1),
    per_page: int = Query(default=50, ge=1, le=100),
) -> SellerFurniturePage:
    store = await _require_store(db, current_user)
    total = (await db.execute(
        select(func.count()).select_from(Furniture).where(Furniture.store_id == store.id)
    )).scalar_one()
    rows = (await db.execute(
        select(Furniture).where(Furniture.store_id == store.id)
        .order_by(Furniture.created_at.desc()).offset((page - 1) * per_page).limit(per_page)
    )).scalars().all()
    return SellerFurniturePage(items=[_out(f, request) for f in rows], total=total, page=page, per_page=per_page)


@router.post(
    "/furniture",
    response_model=SellerFurnitureOut,
    status_code=status.HTTP_201_CREATED,
    summary="Upload a 3D model (.glb) into the caller's shop; it waits for an admin",
)
async def upload_furniture(
    request: Request,
    current_user: CurrentUser,
    db: DbSession,
    file: UploadFile,
    name_uz: str = Form(..., min_length=1, max_length=200),
    category: str = Form(...),
    room_type: str | None = Form(default=None),
    styles: str | None = Form(default=None),
    placement: str = Form(default="pol"),
    model_yaw: int = Form(default=0),
    price_uzs: int | None = Form(default=None, ge=0),
    footprint_w: float | None = Form(default=None, ge=0.01, le=2000),
    footprint_d: float | None = Form(default=None, ge=0.01, le=2000),
    height_cm: float | None = Form(default=None, ge=0.01, le=1000),
    thumbnail: UploadFile | None = None,
) -> SellerFurnitureOut:
    store = await _require_approved_store(db, current_user)

    if category not in FURNITURE_CATEGORIES:
        raise HTTPException(status_code=422, detail=translate_detail("category {allowed} dan biri bo'lishi kerak", allowed=', '.join(sorted(FURNITURE_CATEGORIES))))
    if room_type is not None and room_type not in ROOM_TYPES:
        raise HTTPException(status_code=422, detail=translate_detail("room_type {allowed} dan biri (yoki bo'sh) bo'lishi kerak", allowed=', '.join(sorted(ROOM_TYPES))))
    if placement not in PLACEMENTS:
        raise HTTPException(status_code=422, detail=translate_detail("placement {allowed} dan biri bo'lishi kerak", allowed=', '.join(sorted(PLACEMENTS))))
    if model_yaw not in get_args(ModelYaw):
        raise HTTPException(status_code=422, detail=translate_detail("model_yaw {allowed} dan biri bo'lishi kerak", allowed=", ".join(map(str, get_args(ModelYaw)))))
    try:
        style_list = parse_styles_form(styles)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=translate_detail("styles {allowed} dan bo'lishi kerak", allowed=", ".join(FURNITURE_STYLES))) from exc

    pending = (await db.execute(
        select(func.count()).select_from(Furniture)
        .where(Furniture.store_id == store.id, Furniture.status == "pending")
    )).scalar_one()
    if pending >= _MAX_PENDING_MODELS:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Tasdiqlanmagan modellar ko'p. Avval ular ko'rib chiqilishini kuting",
        )

    glb = await file.read(_MAX_GLB_BYTES + 1)
    if not glb:
        raise HTTPException(status_code=400, detail="Bo'sh fayl yuborildi")
    if len(glb) > _MAX_GLB_BYTES:
        raise HTTPException(status_code=413, detail=translate_detail("Fayl hajmi {mb} MB dan oshmasligi kerak", mb=_MAX_GLB_BYTES // (1024 * 1024)))
    if is_glb_json_too_big(glb):
        raise HTTPException(status_code=413, detail=translate_detail("Fayl ichidagi model tavsifi (JSON) {mb} MB dan oshmasligi kerak", mb=MAX_GLB_JSON_BYTES // (1024 * 1024)))
    if not is_glb_with_meshes(glb):
        raise HTTPException(status_code=415, detail="Fayl haqiqiy .glb emas")

    thumb_bytes: bytes | None = None
    thumb_type = ""
    if thumbnail is not None and (thumbnail.filename or ""):
        thumb_type = thumbnail.content_type or ""
        if thumb_type not in _THUMB_EXT:
            raise HTTPException(status_code=415, detail="Rasm faqat jpeg/png/webp formatida bo'lishi mumkin")
        thumb_bytes = await thumbnail.read()
        if len(thumb_bytes) > _MAX_THUMB_BYTES:
            raise HTTPException(status_code=413, detail=translate_detail("Rasm hajmi {mb} MB dan oshmasligi kerak", mb=_MAX_THUMB_BYTES // (1024 * 1024)))
        if thumb_bytes and not thumb_bytes.startswith(_THUMB_MAGIC[thumb_type]):
            raise HTTPException(status_code=415, detail="Rasm fayli buzilgan yoki noto'g'ri formatda")

    thumbnail_key: str | None = None
    if thumb_bytes:
        tkey = f"furniture/{uuid_module.uuid4()}_thumb.{_THUMB_EXT[thumb_type]}"
        try:
            stored = await upload_file(thumb_bytes, tkey, content_type=thumb_type)
        except Exception as exc:
            logger.error("seller_thumbnail_upload_failed", key=tkey, error=str(exc))
            raise HTTPException(status_code=502, detail="Rasmni saqlab bo'lmadi") from exc
        thumbnail_key = stored if stored.startswith("http") else tkey

    gkey = f"furniture/{uuid_module.uuid4()}.glb"
    try:
        stored_glb = await upload_file(glb, gkey, content_type="model/gltf-binary")
    except Exception as exc:
        logger.error("seller_glb_upload_failed", key=gkey, error=str(exc))
        # The exception prevents all commit hooks from running.
        await _delete_files([tkey] if thumbnail_key else [], "seller_orphan_thumbnail_delete_failed")
        raise HTTPException(status_code=502, detail="Modelni saqlab bo'lmadi") from exc

    furniture = Furniture(
        store_id=store.id,
        category=category,
        room_type=room_type,
        styles=style_list,
        styles_source="manual" if style_list else None,
        placement=placement,
        model_yaw=model_yaw,
        name_uz=name_uz.strip(),
        price_uzs=price_uzs,
        glb_key=stored_glb if stored_glb.startswith("http") else gkey,
        thumbnail_key=thumbnail_key,
        footprint_w=footprint_w,
        footprint_d=footprint_d,
        height_cm=height_cm,
        exact_size=all(v is not None for v in (footprint_w, footprint_d, height_cm)),
        status="pending",
        is_active=False,
    )
    db.add(furniture)
    await db.flush()
    await db.refresh(furniture)
    enqueue_optimize_after_commit(db, "furniture", str(furniture.id))
    if not style_list:
        enqueue_style_after_commit(db, str(furniture.id))
    logger.info("seller_model_uploaded", id=str(furniture.id), store_id=str(store.id), user_id=str(current_user.id))
    notify_admin(
        db, "product",
        {"type": "model", "name": furniture.name_uz, "price_uzs": furniture.price_uzs, "store_name": store.name},
        group=str(store.id),
    )
    return _out(furniture, request)


async def _own_model(db: DbSession, user, furniture_id: uuid_module.UUID) -> Furniture:
    """The model, only if it belongs to the caller's shop. Someone else's id and a
    missing one answer the same 404, so ids cannot be probed."""
    store = await _require_store(db, user)
    f = (await db.execute(select(Furniture).where(Furniture.id == furniture_id))).scalar_one_or_none()
    if f is None or f.store_id != store.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Model topilmadi")
    return f


@router.patch("/furniture/{furniture_id}", response_model=SellerFurnitureOut, summary="Edit one of the caller's models")
async def update_furniture(
    furniture_id: uuid_module.UUID,
    body: SellerFurnitureUpdate,
    request: Request,
    current_user: CurrentUser,
    db: DbSession,
) -> SellerFurnitureOut:
    f = await _own_model(db, current_user, furniture_id)
    changes = body.model_dump(exclude_unset=True)

    if "category" in changes and changes["category"] not in FURNITURE_CATEGORIES:
        raise HTTPException(status_code=422, detail="category noto'g'ri")
    if changes.get("room_type") is not None and changes["room_type"] not in ROOM_TYPES:
        raise HTTPException(status_code=422, detail="room_type noto'g'ri")
    if "placement" in changes and changes["placement"] not in PLACEMENTS:
        raise HTTPException(status_code=422, detail="placement noto'g'ri")
    if "styles" in changes:
        if changes["styles"] is None:
            del changes["styles"]  # null means "leave as is", never "wipe"
        else:
            try:
                changes["styles"] = normalize_styles(changes["styles"])
                changes["styles_source"] = "manual"
            except ValueError as exc:
                raise HTTPException(status_code=422, detail=translate_detail("styles {allowed} dan bo'lishi kerak", allowed=", ".join(FURNITURE_STYLES))) from exc
    # Only an approved model may be shown: this switch hides and re-shows it, it
    # does not bypass moderation.
    if changes.get("is_active") is True and f.status != "approved":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Model hali tasdiqlanmagan")

    f.apply_seller_edits(changes)
    await db.flush()
    await db.refresh(f)
    _invalidate_after_commit(db, "furniture:")
    return _out(f, request)


@router.delete("/furniture/{furniture_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete one of the caller's models")
async def delete_furniture(furniture_id: uuid_module.UUID, current_user: CurrentUser, db: DbSession) -> None:
    f = await _own_model(db, current_user, furniture_id)
    keys = [*model_keys(f.glb_key, f.glb_opt_key), f.thumbnail_key]
    await db.delete(f)
    await db.flush()
    _invalidate_after_commit(db, "furniture:")
    _delete_files_after_commit(db, [storage_key_from(k) for k in keys if k], "seller_model_file_delete_failed")
    logger.info("seller_model_deleted", id=str(furniture_id), user_id=str(current_user.id))


# ── The shop's wallpapers ────────────────────────────────────────────────────


async def _own_wallpaper(db: DbSession, user, wallpaper_id: uuid_module.UUID) -> tuple[Store, Wallpaper]:
    """The wallpaper, only if it belongs to the caller's (approved) shop. Someone
    else's id and a missing one answer the same 404, so ids cannot be probed."""
    store = await _require_approved_store(db, user)
    w = (await db.execute(select(Wallpaper).where(Wallpaper.id == wallpaper_id))).scalar_one_or_none()
    if w is None or w.store_id != store.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Oboy topilmadi")
    w.store = store  # set directly: _out reads it and a lazy load would fail here
    return store, w


async def _require_free_image(db: DbSession, store: Store, digest: str, *, except_id: uuid_module.UUID | None = None) -> None:
    """One image per (sha256, kind): 409 if an oboy with these bytes exists. The
    answer says whether it is the caller's own, but a foreign row is never touched."""
    query = select(Wallpaper).where(Wallpaper.sha256 == digest, Wallpaper.kind == "oboy")
    if except_id is not None:
        query = query.where(Wallpaper.id != except_id)
    found = (await db.execute(query)).scalars().first()
    if found is None:
        return
    if found.store_id == store.id:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Bu oboy ro'yxatingizda bor, uni tahrirlang")
    raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Bu rasm kutubxonada allaqachon bor")


async def _require_pending_room(db: DbSession, store: Store) -> None:
    pending = (await db.execute(
        select(func.count()).select_from(Wallpaper).where(Wallpaper.store_id == store.id, Wallpaper.status == "pending")
    )).scalar_one()
    if pending >= _MAX_PENDING_WALLPAPERS:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Tekshiruvni kutayotgan oboylar juda ko'p (50)",
        )


async def _store_wallpaper_image(file: UploadFile, data: bytes, folder: str = "wallpapers") -> tuple[str, str]:
    """Put the image in storage; returns (storage_key, content_type). The image the studio draws
    is stored optimized (app.services.wallpaper_optimize); the seller's original photo as sent."""
    content_type = file.content_type or "image/jpeg"
    ext = _EXT_BY_TYPE.get(content_type, 'jpg')
    if folder != _ORIGINALS_FOLDER:
        data, content_type, ext = await stored_form(data, content_type, ext)
    key = f"{folder}/{uuid_module.uuid4()}.{ext}"
    try:
        stored_url = await upload_file(data, key, content_type=content_type)
    except Exception as exc:
        logger.error("seller_wallpaper_upload_failed", key=key, error=str(exc))
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail="Rasmni saqlab bo'lmadi") from exc
    return (stored_url if stored_url.startswith("http") else key), content_type


def _is_hidden_by_shop(w: Wallpaper) -> bool:
    return w.status == "rejected" and w.moderation_note == _HIDDEN_BY_SHOP


async def _flush_new_image(db: DbSession) -> None:
    """Flush, turning a lost race on the (sha256, kind) unique index (two uploads
    of the same bytes at once) into the same 409 as the lookup before it."""
    try:
        await db.flush()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Bu rasm kutubxonada allaqachon bor") from exc


def _clean_wallpaper_name(name: str) -> str:
    name = name.strip()
    if not name:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="name bo'sh bo'lmasligi kerak")
    return name


_ORIGINALS_FOLDER = "wallpapers/originals"


@router.post(
    "/wallpapers/clean",
    response_class=Response,
    responses={200: {"content": {"image/jpeg": {}}}},
    summary="Clean a wallpaper photo (even light, less glare, tileable edges); stores nothing",
)
async def clean_wallpaper_photo(current_user: CurrentUser, db: DbSession, file: UploadFile) -> Response:
    """Free and on our own server: no AI service is called. The phone has already
    straightened the photo; the seller then picks the cleaned or the original one."""
    await _require_approved_store(db, current_user)
    data = await read_wallpaper_image(file)
    try:
        cleaned = await run_in_threadpool(clean_wallpaper, data)
    except CleanupError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Rasmni o'qib bo'lmadi") from exc
    logger.info("seller_wallpaper_cleaned", user_id=str(current_user.id), in_bytes=len(data), out_bytes=len(cleaned))
    return Response(content=cleaned, media_type="image/jpeg")


@router.post(
    "/wallpapers/auto-brightness",
    summary="The server's suggested brightness for a photo the form holds; stores nothing",
)
async def auto_brightness_for_photo(
    current_user: CurrentUser,
    db: DbSession,
    image: UploadFile,
    # As the upload will send it: true evens the photo out first, false leaves it, absent lets the
    # automatic pass decide (the suggestion is then measured on what that pass would store).
    flattened: bool | None = Form(default=None),
    # An edit's new photo: the oboy it is for, so the automatic pass's decision is asked with that
    # row's ai_pattern, as the background pass will ask it (review 2026-12-21, 02).
    wallpaper_id: uuid_module.UUID | None = Form(default=None),
) -> dict[str, float]:
    """Free and on our own server (spec 2026-12-20-wallpaper-auto-brightness): the photo's bright
    spots (luminance p95) brought near white, 1.0–1.6 in 0.05 steps (never darker), 1.0 when it is already close or dark."""
    if wallpaper_id is not None:
        _, w = await _own_wallpaper(db, current_user, wallpaper_id)
        ai_pattern = w.ai_pattern
    else:
        await _require_approved_store(db, current_user)
        ai_pattern = None  # a new oboy: nothing describes it yet, as in the background pass
    data = await read_wallpaper_image(image)
    try:
        value = await suggest_brightness(data, flattened, ai_pattern=ai_pattern)
    except FlattenUnavailable as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Rasmni o'qib bo'lmadi") from exc
    return {"brightness": value}


@router.get("/wallpapers", response_model=list[WallpaperOut], summary="The caller's own wallpapers, every status")
async def list_wallpapers(request: Request, current_user: CurrentUser, db: DbSession) -> list[WallpaperOut]:
    store = await _require_store(db, current_user)
    rows = (await db.execute(
        select(Wallpaper).where(Wallpaper.store_id == store.id).order_by(Wallpaper.created_at.desc())
    )).scalars().all()
    for w in rows:
        w.store = store
    return [_wallpaper_out(w, request) for w in rows]


# The brightness slider's mode as the client says it (review 2026-12-21, 03).
BrightnessMode = Literal["auto", "manual"]


# A pattern's repeat height (rapport): an ordinary paper's is under a metre; a mural's
# panel is sold by its height (height_cm), not repeated.
WALLPAPER_RAPPORT_MAX_CM = 200


@router.post(
    "/wallpapers",
    response_model=WallpaperOut,
    status_code=status.HTTP_201_CREATED,
    summary="Add a roll wallpaper to the caller's shop; it waits for an admin",
)
async def create_wallpaper(
    request: Request,
    current_user: CurrentUser,
    db: DbSession,
    file: UploadFile,
    name: str = Form(..., min_length=1, max_length=120),
    price_uzs: int = Form(..., gt=0),
    width_cm: float = Form(..., ge=30, le=150),
    total_length_m: float = Form(..., ge=1, le=50),
    rapport_cm: float | None = Form(default=None, ge=1, le=WALLPAPER_RAPPORT_MAX_CM),
    original: UploadFile | None = None,
    # «Fotoni tekislash»: true evens the photo's own light out at once (app.services.wallpaper_photo).
    # Absent: the photo is measured in the background and evened out only if it bands
    # (app.tasks.wallpaper_flatten). An explicit false: left as uploaded.
    flattened: bool | None = Form(default=None),
    # The shop's brightness slider (app.services.wallpaper_tone). Absent: the server's suggestion
    # (auto_brightness), which follows the photo if the automatic pass evens it out later.
    brightness: float | None = Form(default=None, ge=BRIGHTNESS_MIN, le=BRIGHTNESS_MAX),
    # The slider's mode, said outright (review 2026-12-21, 03): "auto" = the server's suggestion
    # (no `brightness` with it), "manual" = the shop's own `brightness` (required), kept even when it
    # equals the suggestion. Absent (older apps): a sent value equal to the suggestion counts as auto.
    brightness_mode: BrightnessMode | None = Form(default=None),
) -> WallpaperOut:
    _check_brightness_mode(brightness_mode, brightness, auto=None, creating=True)
    store = await _require_approved_store(db, current_user)
    name = _clean_wallpaper_name(name)
    data = await read_wallpaper_image(file)
    original_data = await read_wallpaper_image(original) if original is not None else None
    digest = hashlib.sha256(data).hexdigest()
    await _require_free_image(db, store, digest)
    await _require_pending_room(db, store)
    key, content_type = await _store_wallpaper_image(file, data)
    original_key = None
    if original is not None:
        original_key, _ = await _store_wallpaper_image(original, original_data, _ORIGINALS_FOLDER)

    w = Wallpaper(
        name=name, kind="oboy", store_id=store.id, price_uzs=price_uzs, width_cm=width_cm,
        total_length_m=total_length_m, rapport_cm=rapport_cm, storage_key=key, original_storage_key=original_key, content_type=content_type,
        size_bytes=len(data), sha256=digest, uploaded_by=current_user.id, status="pending",
    )
    w.store = store
    db.add(w)
    await _flush_new_image(db)
    if flattened:
        await _switch_flattened(w, True)
        await db.flush()
        w.brightness_auto = await _base_auto(w)
    else:
        w.brightness_auto = await measured_auto(data)
        if flattened is None:
            # Measures the picture before the brightness step (wallpaper_photo.current_base), and
            # measures the suggestion again on the evened-out photo.
            auto_flatten_after_commit(db, w)
    target = _choose_brightness(w, brightness, brightness_mode)
    if target is not None and not is_neutral(target):
        await _set_brightness(w, target)
    await db.flush()
    await db.refresh(w, attribute_names=["created_at"])
    logger.info("seller_wallpaper_added", id=str(w.id), store_id=str(store.id), user_id=str(current_user.id))
    notify_admin(
        db, "product",
        {"type": "wallpaper", "name": w.name, "price_uzs": w.price_uzs, "store_name": store.name},
        group=str(store.id),
    )
    return _wallpaper_out(w, request)


@router.patch("/wallpapers/{wallpaper_id}", response_model=WallpaperOut, summary="Edit one of the caller's wallpapers")
async def update_wallpaper(
    wallpaper_id: uuid_module.UUID,
    request: Request,
    current_user: CurrentUser,
    db: DbSession,
    file: UploadFile | None = None,
    name: str | None = Form(default=None, min_length=1, max_length=120),
    price_uzs: int | None = Form(default=None, gt=0),
    width_cm: float | None = Form(default=None, ge=30, le=150),
    total_length_m: float | None = Form(default=None, ge=1, le=50),
    # 0 clears it: a pattern with no repeat the shop wants to give.
    rapport_cm: float | None = Form(default=None, ge=0, le=WALLPAPER_RAPPORT_MAX_CM),
    original: UploadFile | None = None,
    # Absent leaves the «Fotoni tekislash» switch as it is; with a new photo, absent lets the
    # background pass measure it (app.tasks.wallpaper_flatten) and an explicit false does not.
    flattened: bool | None = Form(default=None),
    # The shop's brightness slider (app.services.wallpaper_tone). Absent leaves it as it is; a new
    # photo without it starts at 1. Allowed on a live oboy too and does NOT send it back for review:
    # the picture is the same photo (same sha256), only its tone changes.
    brightness: float | None = Form(default=None, ge=BRIGHTNESS_MIN, le=BRIGHTNESS_MAX),
    # true: back to the server's suggestion («Avtoga qaytarish»). Not with `brightness`. A new photo
    # without `brightness` gets the suggestion anyway.
    auto_brightness: bool | None = Form(default=None),
    # As on create: "auto" is «Avtoga qaytarish» (same as auto_brightness=true), "manual" marks the
    # brightness as the shop's own — with `brightness`, or alone to keep the value it has now.
    brightness_mode: BrightnessMode | None = Form(default=None),
) -> WallpaperOut:
    if brightness is not None and auto_brightness:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="brightness va auto_brightness birga yuborilmaydi")
    _check_brightness_mode(brightness_mode, brightness, auto=auto_brightness, creating=False)
    if brightness_mode == "auto":
        auto_brightness = True
    store, w = await _own_wallpaper(db, current_user, wallpaper_id)
    if original is not None and file is None:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="original faqat yangi rasm bilan yuboriladi")
    hidden = _is_hidden_by_shop(w)
    if file is not None and (w.status == "approved" or hidden):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Tasdiqlangan oboyning rasmini almashtirib bo'lmaydi")
    if name is not None:
        name = _clean_wallpaper_name(name)

    new_image: tuple[bytes, str, str] | None = None
    if file is not None:
        data = await read_wallpaper_image(file)
        digest = hashlib.sha256(data).hexdigest()
        await _require_free_image(db, store, digest, except_id=w.id)
        new_image = (data, digest, file.content_type or "image/jpeg")
    original_data = await read_wallpaper_image(original) if original is not None else None

    # An edit to a rejected oboy sends it back for review, so it takes a place in the queue.
    # (A row the shop hid was approved before, so editing it just shows it again.)
    resubmit = w.status == "rejected" and not hidden
    if resubmit:
        await _require_pending_room(db, store)

    if new_image is not None:
        data, digest, _ = new_image
        w.storage_key, w.content_type = await _store_wallpaper_image(file, data)
        w.sha256, w.size_bytes = digest, len(data)
        # A new photo brings its own original, or none: an old one would not match it.
        w.original_storage_key = None
        if original is not None:
            w.original_storage_key, _ = await _store_wallpaper_image(original, original_data, _ORIGINALS_FOLDER)
        # A new picture under a new key, stored as it came: the switch and the slider start over.
        w.flattened = False
        w.brightness = 1.0
        w.brightness_auto = await measured_auto(data)
        w.brightness_is_auto = False
    base_changed = False
    if flattened is not None:
        was = bool(w.flattened)
        await _switch_flattened(w, flattened)
        if bool(w.flattened) != was:
            base_changed = True
            w.brightness_auto = await _base_auto(w)
    if brightness is not None:
        _choose_brightness(w, brightness, brightness_mode)
        await _set_brightness(w, brightness)
    elif brightness_mode == "manual":
        w.brightness_is_auto = False  # the value the picture has now (1 with a new photo) is the shop's
    elif auto_brightness or new_image is not None or (base_changed and w.brightness_is_auto):
        if w.brightness_auto is None and new_image is None and not base_changed:
            w.brightness_auto = await _base_auto(w)  # a row from before the suggestion, on the shop's ask
        if w.brightness_auto is not None:
            w.brightness_is_auto = True
            await _set_brightness(w, w.brightness_auto)
    for field, value in (("name", name), ("price_uzs", price_uzs), ("width_cm", width_cm), ("total_length_m", total_length_m)):
        if value is not None:
            setattr(w, field, value)
    if rapport_cm is not None:
        w.rapport_cm = rapport_cm or None
    if resubmit:
        w.status, w.moderation_note = "pending", None
    elif hidden:
        w.status, w.moderation_note = "approved", None
    if new_image is not None:
        await _flush_new_image(db)
        if flattened is None:
            auto_flatten_after_commit(db, w)
    else:
        await db.flush()
    if w.status == "approved" and (flattened is not None or new_image is not None or brightness is not None or auto_brightness):
        # The picture changed on a live oboy: described again for the AI designer (ai_colors).
        enqueue_describe_after_commit(db, "oboy", str(w.id))
    logger.info("seller_wallpaper_updated", id=str(w.id), user_id=str(current_user.id))
    if resubmit:
        notify_admin(
            db, "product",
            {"type": "wallpaper", "name": w.name, "price_uzs": w.price_uzs, "store_name": store.name, "resubmit": True},
            group=str(store.id),
        )
    return _wallpaper_out(w, request)


async def _switch_flattened(w: Wallpaper, on: bool) -> None:
    try:
        await set_flattened(w, on)
    except FlattenUnavailable as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Bu rasmni tekislab bo'lmadi") from exc


def _check_brightness_mode(mode: str | None, sent: float | None, *, auto: bool | None, creating: bool) -> None:
    """422 for a mode that contradicts the other brightness fields."""
    if mode == "auto" and sent is not None:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="brightness_mode=auto bilan brightness yuborilmaydi")
    if mode == "manual" and auto:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="brightness_mode=manual bilan auto_brightness yuborilmaydi")
    if mode == "manual" and creating and sent is None:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="brightness_mode=manual uchun brightness kerak")


def _choose_brightness(w: Wallpaper, sent: float | None, mode: str | None = None) -> float | None:
    """The brightness to apply now that ``w.brightness_auto`` is known: the one the shop sent, else
    the suggestion. Marks whether it is the suggestion: by *mode* when the client says it; without
    it (older apps) a sent value equal to the suggestion counts as auto."""
    auto = w.brightness_auto
    if sent is None:
        w.brightness_is_auto = auto is not None
        return auto
    if mode == "manual":
        w.brightness_is_auto = False
        return sent
    w.brightness_is_auto = auto is not None and abs(float(sent) - float(auto)) < 1e-3
    return sent


async def _base_auto(w: Wallpaper) -> float | None:
    return await base_auto(w)


async def _set_brightness(w: Wallpaper, b: float) -> None:
    try:
        await set_brightness(w, b)
    except FlattenUnavailable as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Rasm yorqinligini o'zgartirib bo'lmadi") from exc


@router.delete("/wallpapers/{wallpaper_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Remove one of the caller's wallpapers")
async def delete_wallpaper(wallpaper_id: uuid_module.UUID, current_user: CurrentUser, db: DbSession) -> None:
    _, w = await _own_wallpaper(db, current_user, wallpaper_id)
    if _is_hidden_by_shop(w):
        return  # already removed by the shop; the row stays for the rooms priced with it
    if w.status == "approved":
        # Old rooms priced with it keep working, so the row stays; it just leaves the library.
        w.status, w.moderation_note = "rejected", _HIDDEN_BY_SHOP
        await db.flush()
    else:
        await db.delete(w)
        await db.flush()
    logger.info("seller_wallpaper_removed", id=str(wallpaper_id), user_id=str(current_user.id))


# ── Orders for the caller's shop ─────────────────────────────────────────────


@router.get(
    "/orders",
    response_model=list[SellerOrderOut],
    summary="Orders placed with the caller's shop, newest first",
)
async def list_orders(
    current_user: CurrentUser,
    db: DbSession,
    page: int = Query(default=1, ge=1),
    per_page: int = Query(default=50, ge=1, le=100),
) -> list[SellerOrderOut]:
    store = await _require_approved_store(db, current_user)
    result = await db.execute(
        select(Order)
        .where(Order.store_id == store.id)
        .options(selectinload(Order.lines))
        .order_by(Order.created_at.desc())
        .offset((page - 1) * per_page)
        .limit(per_page)
    )
    return [SellerOrderOut.model_validate(o) for o in result.scalars().all()]


async def _locked_shop_order(db, store, order_id) -> Order:
    result = await db.execute(
        select(Order)
        .where(Order.id == order_id, Order.store_id == store.id)
        .options(selectinload(Order.lines))
        .with_for_update(of=Order)
    )
    order = result.scalar_one_or_none()
    if order is None:
        # Someone else's order looks exactly like one that does not exist.
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Buyurtma topilmadi")
    return order


@router.patch(
    "/orders/{order_id}/payment",
    response_model=SellerOrderOut,
    summary="Record that the buyer paid on delivery (cash or card to the courier), or undo it",
)
async def set_order_payment(
    order_id: uuid_module.UUID,
    body: OrderPaymentUpdate,
    current_user: CurrentUser,
    db: DbSession,
) -> SellerOrderOut:
    store = await _require_approved_store(db, current_user)
    order = await _locked_shop_order(db, store, order_id)
    if change_payment_status(order, body.payment_status):
        await db.flush()
        logger.info("order_payment_changed", order_id=str(order.id), store_id=str(store.id),
                    payment_status=body.payment_status)
    return SellerOrderOut.model_validate(order)


@router.patch(
    "/orders/{order_id}/status",
    response_model=SellerOrderOut,
    summary="Move one of the shop's orders to its next stage",
)
async def advance_order(
    order_id: uuid_module.UUID,
    body: OrderStatusUpdate,
    current_user: CurrentUser,
    db: DbSession,
) -> SellerOrderOut:
    store = await _require_approved_store(db, current_user)
    # Locked for the update: two taps (or two devices) must not both read
    # "accepted" and each move it on, skipping a stage.
    result = await db.execute(
        select(Order)
        .where(Order.id == order_id, Order.store_id == store.id)
        .options(selectinload(Order.lines))
        .with_for_update(of=Order)
    )
    order = result.scalar_one_or_none()
    if order is None:
        # Someone else's order looks exactly like one that does not exist.
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Buyurtma topilmadi")

    changed = change_status(order, body.status, by="seller", cancellable=SELLER_CAN_CANCEL, reason=body.reason)
    if not changed:
        return SellerOrderOut.model_validate(order)  # a repeated tap changes nothing
    await db.flush()
    logger.info("order_status_changed", order_id=str(order.id), store_id=str(store.id), status=body.status)
    # Told only once the move is durable; values copied out so the hook needs no ORM object.
    buyer_id, new_status = order.user_id, order.status

    async def _push() -> None:
        notify(buyer_id, "order_status", {"status": new_status})

    run_after_commit(db, _push)
    return SellerOrderOut.model_validate(order)
