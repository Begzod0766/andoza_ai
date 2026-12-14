"""A shop's own tile and parquet/laminate (2026-12-12 categories design).

They are rows of the same ``materials`` catalogue the Studio floor picker, the shop
pages and the estimate read, so an approved one appears there with nothing else to wire.
Until an admin approves it a row is ``pending`` and every buyer-facing read leaves it out
(``app.models.store.material_live`` / ``material_approved``). Rows an admin or a seed put
in the same shop (``uploaded_by`` null) are not the seller's to see or edit.

Editing an approved row's price or properties sends it back to review, so a price no one
checked never reaches an estimate; a name-only edit does not. An approved photo cannot be
swapped (as with wallpapers).
"""
from __future__ import annotations

import uuid as uuid_module
from decimal import ROUND_HALF_UP, Decimal

import structlog
from fastapi import APIRouter, Depends, Form, HTTPException, Request, UploadFile, status
from sqlalchemy import func, or_, select

from app.api.v1.deps import CurrentUser, DbSession, registered_user
from app.core.storage import absolute_media_url, public_url
from app.models.material import SELLER_MATERIAL_CATEGORIES, TILE_FINISHES, TILE_SURFACES, Material
from app.models.store import Store
from app.routers.admin_catalog import _delete_files_after_commit, _invalidate_after_commit
from app.routers.seller import _require_approved_store, _require_store, _store_wallpaper_image
from app.routers.wallpapers import read_wallpaper_image
from app.schemas.seller import SellerMaterialOut

logger = structlog.get_logger(__name__)

router = APIRouter(prefix="/seller/materials", tags=["seller"], dependencies=[Depends(registered_user("business"))])

MIN_PRICE_UZS = 1_000
MAX_PRICE_UZS = 20_000_000
MIN_TILE_MM, MAX_TILE_MM = 50, 2000
MIN_THICKNESS_MM, MAX_THICKNESS_MM = 2, 30
# The floor area a board photo shows (Material.face_w_mm/face_h_mm), mm; as the Studio takes it.
MIN_FACE_MM, MAX_FACE_MM = 50, 5000
MAX_PENDING_MATERIALS = 50
_FOLDER = "materials"
_BOARDS = ("parket", "laminat")
# How the 3D floor shines: glossy tile near a mirror, matte tile and boards rougher.
_ROUGHNESS = {"glossy": 0.15, "matte": 0.7}
_BOARD_ROUGHNESS = 0.5
# Fields whose change on an approved row needs a new review (the name does not).
_REVIEWED = ("category", "price_uzs", "finish", "tile_w_mm", "tile_h_mm", "surface", "thickness_mm",
             "face_w_mm", "face_h_mm")


def material_out(m: Material, request: Request) -> SellerMaterialOut:
    return SellerMaterialOut(
        id=m.id, category=m.category, name=m.name_uz, price_uzs=m.price_uzs,
        image_url=absolute_media_url(request, m.texture_key) if m.texture_key else m.image_url,
        status=m.status, moderation_note=m.moderation_note, finish=m.finish,
        tile_w_mm=m.tile_w_mm, tile_h_mm=m.tile_h_mm, surface=m.surface,
        thickness_mm=float(m.thickness_mm) if m.thickness_mm is not None else None,
        face_w_mm=m.face_w_mm, face_h_mm=m.face_h_mm,
        created_at=m.created_at,
    )


def _bad(detail: str) -> HTTPException:
    return HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=detail)


def _clean_name(name: str) -> str:
    name = name.strip()
    if not name or len(name) > 200:
        raise _bad("Nomi 1–200 belgi bo'lishi kerak")
    return name


def _check_price(price: int) -> None:
    if not MIN_PRICE_UZS <= price <= MAX_PRICE_UZS:
        raise _bad("Narx 1 000 – 20 000 000 so'm/m² oralig'ida bo'lishi kerak")


def _validated(category: str, finish: str | None, w: int | None, h: int | None,
               surface: str | None, thickness: float | None) -> dict:
    """The kind-specific fields as they will be stored, or a 422: a tile needs its finish,
    size and surface and takes no thickness; a board takes only an optional thickness."""
    if category not in SELLER_MATERIAL_CATEGORIES:
        raise _bad("category plitka, parket yoki laminat bo'lishi kerak")
    if category == "plitka":
        if finish not in TILE_FINISHES:
            raise _bad("finish glossy yoki matte bo'lishi kerak")
        if surface not in TILE_SURFACES:
            raise _bad("surface pol, devor yoki both bo'lishi kerak")
        if w is None or h is None:
            raise _bad("tile_w_mm va tile_h_mm kerak")
        if not (MIN_TILE_MM <= w <= MAX_TILE_MM and MIN_TILE_MM <= h <= MAX_TILE_MM):
            raise _bad("Kafel tomoni 50–2000 mm bo'lishi kerak")
        if thickness is not None:
            raise _bad("Kafelda qalinlik bo'lmaydi")
        return {"finish": finish, "tile_w_mm": min(w, h), "tile_h_mm": max(w, h), "surface": surface,
                "thickness_mm": None, "pbr_roughness": _ROUGHNESS[finish]}
    if finish is not None or surface is not None or w is not None or h is not None:
        raise _bad("Parket va laminatda yuza, o'lcham va joy bo'lmaydi")
    if thickness is not None:
        # One decimal, as Numeric(4,1) keeps it (half up, like Postgres): compared unrounded,
        # a resent 8.25 would differ from the stored 8.3 and re-review an approved row.
        thickness = float(Decimal(str(thickness)).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))
    if thickness is not None and not MIN_THICKNESS_MM <= thickness <= MAX_THICKNESS_MM:
        raise _bad("Qalinlik 2–30 mm bo'lishi kerak")
    return {"finish": None, "tile_w_mm": None, "tile_h_mm": None, "surface": None,
            "thickness_mm": thickness, "pbr_roughness": _BOARD_ROUGHNESS}


def _face(category: str, w: int | None, h: int | None) -> dict:
    """A board photo's real floor size (both or neither), so the Studio lays it at its size;
    a tile's face is one tile (tile_w/h_mm) and takes none."""
    if w is None and h is None:
        return {"face_w_mm": None, "face_h_mm": None}
    if category not in _BOARDS:
        raise _bad("Rasm o'lchami faqat parket va laminatda bo'ladi")
    if w is None or h is None or not (MIN_FACE_MM <= w <= MAX_FACE_MM and MIN_FACE_MM <= h <= MAX_FACE_MM):
        raise _bad("face_w_mm va face_h_mm birga, 50–5000 mm bo'lishi kerak")
    return {"face_w_mm": w, "face_h_mm": h}


async def _require_pending_room(db: DbSession, store: Store) -> None:
    pending = (await db.execute(
        select(func.count()).select_from(Material).where(Material.store_id == store.id, Material.status == "pending")
    )).scalar_one()
    if pending >= MAX_PENDING_MATERIALS:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Tekshiruvni kutayotgan mahsulotlar juda ko'p (50)",
        )


# An approved row the shop deleted (review 2026-12-12): rooms that picked it keep it, so it is
# hidden (inactive, out of the catalogue and of this list), not removed. Same note as wallpapers.
_REMOVED_BY_SHOP = "Do'kon olib tashladi"


def _removed_by_shop(m: Material) -> bool:
    return m.status == "approved" and m.is_active is False and m.moderation_note == _REMOVED_BY_SHOP


async def _own_row(db: DbSession, user, material_id: uuid_module.UUID) -> tuple[Store, Material]:
    """The row, only if the caller's approved shop uploaded it from the app. A foreign,
    missing or admin-entered row answers the same 404, so ids cannot be probed."""
    store = await _require_approved_store(db, user)
    m = (await db.execute(select(Material).where(Material.id == material_id))).scalar_one_or_none()
    if (m is None or m.store_id != store.id or m.uploaded_by is None
            or m.category not in SELLER_MATERIAL_CATEGORIES or _removed_by_shop(m)):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Mahsulot topilmadi")
    return store, m


@router.get("", response_model=list[SellerMaterialOut], summary="The caller's own tile and parquet, every status")
async def list_materials(request: Request, current_user: CurrentUser, db: DbSession) -> list[SellerMaterialOut]:
    store = await _require_store(db, current_user)
    rows = (await db.execute(
        select(Material)
        .where(
            Material.store_id == store.id,
            Material.uploaded_by.is_not(None),
            Material.category.in_(SELLER_MATERIAL_CATEGORIES),
            or_(Material.moderation_note.is_(None), Material.moderation_note != _REMOVED_BY_SHOP),
        )
        .order_by(Material.created_at.desc())
    )).scalars().all()
    return [material_out(m, request) for m in rows]


@router.post("", response_model=SellerMaterialOut, status_code=status.HTTP_201_CREATED,
             summary="Add a tile or a parquet/laminate to the caller's shop; it waits for an admin")
async def create_material(
    request: Request,
    current_user: CurrentUser,
    db: DbSession,
    file: UploadFile,
    category: str = Form(...),
    name: str = Form(...),
    price_uzs: int = Form(...),
    finish: str | None = Form(default=None),
    tile_w_mm: int | None = Form(default=None),
    tile_h_mm: int | None = Form(default=None),
    surface: str | None = Form(default=None),
    thickness_mm: float | None = Form(default=None),
    face_w_mm: int | None = Form(default=None),
    face_h_mm: int | None = Form(default=None),
) -> SellerMaterialOut:
    name = _clean_name(name)
    _check_price(price_uzs)
    kind = _validated(category, finish, tile_w_mm, tile_h_mm, surface, thickness_mm)
    kind.update(_face(category, face_w_mm, face_h_mm))
    store = await _require_approved_store(db, current_user)
    await _require_pending_room(db, store)
    data = await read_wallpaper_image(file)
    key, _ = await _store_wallpaper_image(file, data, _FOLDER)

    m = Material(
        store_id=store.id, category=category, name_uz=name, unit="m2", price_uzs=price_uzs,
        # Inactive until approved (approve turns it on): the admin products tab reads is_active.
        texture_key=key, image_url=public_url(key), is_active=False, status="pending",
        uploaded_by=current_user.id, **kind,
    )
    db.add(m)
    await db.flush()
    await db.refresh(m, attribute_names=["created_at"])
    logger.info("seller_material_added", id=str(m.id), store_id=str(store.id), category=category)
    return material_out(m, request)


@router.patch("/{material_id}", response_model=SellerMaterialOut, summary="Edit one of the caller's tile or parquet")
async def update_material(
    material_id: uuid_module.UUID,
    request: Request,
    current_user: CurrentUser,
    db: DbSession,
    file: UploadFile | None = None,
    category: str | None = Form(default=None),
    name: str | None = Form(default=None),
    price_uzs: int | None = Form(default=None),
    finish: str | None = Form(default=None),
    tile_w_mm: int | None = Form(default=None),
    tile_h_mm: int | None = Form(default=None),
    surface: str | None = Form(default=None),
    thickness_mm: float | None = Form(default=None),
    face_w_mm: int | None = Form(default=None),
    face_h_mm: int | None = Form(default=None),
) -> SellerMaterialOut:
    store, m = await _own_row(db, current_user, material_id)
    if file is not None and m.status == "approved":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Tasdiqlangan mahsulot rasmini almashtirib bo'lmaydi")
    new_category = category if category is not None else m.category
    if (new_category == "plitka") != (m.category == "plitka"):
        raise _bad("Kafelni parketga aylantirib bo'lmaydi, yangisini qo'shing")
    if name is not None:
        name = _clean_name(name)
    if price_uzs is not None:
        _check_price(price_uzs)

    def pick(new, old):
        return new if new is not None else old

    kind = _validated(
        new_category,
        pick(finish, m.finish),
        pick(tile_w_mm, m.tile_w_mm),
        pick(tile_h_mm, m.tile_h_mm),
        pick(surface, m.surface),
        pick(thickness_mm, float(m.thickness_mm) if m.thickness_mm is not None else None),
    )
    kind.update(_face(new_category, pick(face_w_mm, m.face_w_mm), pick(face_h_mm, m.face_h_mm)))
    after = {"category": new_category, "price_uzs": pick(price_uzs, m.price_uzs), **kind}
    before = {f: getattr(m, f) for f in _REVIEWED}
    before["thickness_mm"] = float(m.thickness_mm) if m.thickness_mm is not None else None
    reviewed_change = any(after[f] != before[f] for f in _REVIEWED)

    resubmit = m.status == "rejected" or (m.status == "approved" and reviewed_change)
    if resubmit:
        await _require_pending_room(db, store)
    if file is not None:
        data = await read_wallpaper_image(file)
        old_key = m.texture_key
        m.texture_key, _ = await _store_wallpaper_image(file, data, _FOLDER)
        if old_key and old_key != m.texture_key:
            _delete_files_after_commit(db, [old_key], "seller_material_photo_delete_failed")
        m.image_url = public_url(m.texture_key)
    if name is not None:
        m.name_uz = name
    for field, value in after.items():
        setattr(m, field, value)
    was_live = m.status == "approved"
    if resubmit:
        m.status, m.moderation_note, m.is_active = "pending", None, False
    await db.flush()
    if was_live:
        _invalidate_after_commit(db, "materials:")
    logger.info("seller_material_updated", id=str(m.id), resubmitted=resubmit)
    return material_out(m, request)


@router.delete("/{material_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete one of the caller's tile or parquet")
async def delete_material(material_id: uuid_module.UUID, current_user: CurrentUser, db: DbSession) -> None:
    _, m = await _own_row(db, current_user, material_id)
    was_live = m.status == "approved"
    if was_live:
        m.is_active = False
        m.moderation_note = _REMOVED_BY_SHOP
    else:
        key = m.texture_key
        await db.delete(m)
        if key:
            _delete_files_after_commit(db, [key], "seller_material_photo_delete_failed")
    await db.flush()
    if was_live:
        _invalidate_after_commit(db, "materials:")
    logger.info("seller_material_removed", id=str(material_id))
