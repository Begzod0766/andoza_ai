"""A shop's own tile and parquet/laminate (2026-12-12 categories design), wall paint, doors and
windows (2026-12-14).

What each kind takes, the unit it is sold in and how the estimate prices it live in
``app.services.seller_kinds``; this router only stores, lists and reviews the rows.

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

import structlog
from fastapi import APIRouter, Depends, Form, HTTPException, Request, UploadFile, status
from sqlalchemy import func, or_, select

from app.api.v1.deps import CurrentUser, DbSession, registered_user
from app.core.storage import absolute_media_url, public_url
from app.models.material import SELLER_MATERIAL_CATEGORIES, Material
from app.models.store import Store
from app.routers.admin_catalog import _delete_files_after_commit, _invalidate_after_commit
from app.routers.seller import _require_approved_store, _require_store, _store_wallpaper_image
from app.routers.wallpapers import read_wallpaper_image
from app.schemas.seller import SellerMaterialOut
from app.services.product_describe_queue import describe_material_after_commit
from app.services.seller_kinds import KIND_FIELDS, KindForm, SellerKind, bad, kind_fields, seller_kind

logger = structlog.get_logger(__name__)

router = APIRouter(prefix="/seller/materials", tags=["seller"], dependencies=[Depends(registered_user("business"))])

MIN_PRICE_UZS = 1_000
MAX_PRICE_UZS = 20_000_000
MAX_PENDING_MATERIALS = 50
_FOLDER = "materials"


def material_out(m: Material, request: Request) -> SellerMaterialOut:
    def num(v):
        return float(v) if v is not None else None

    return SellerMaterialOut(
        id=m.id, category=m.category, name=m.name_uz, price_uzs=m.price_uzs, unit=m.unit,
        image_url=absolute_media_url(request, m.texture_key) if m.texture_key else m.image_url,
        status=m.status, moderation_note=m.moderation_note, finish=m.finish,
        tile_w_mm=m.tile_w_mm, tile_h_mm=m.tile_h_mm, surface=m.surface,
        thickness_mm=num(m.thickness_mm), face_w_mm=m.face_w_mm, face_h_mm=m.face_h_mm, color_hex=m.color_hex, pack_qty=num(m.pack_qty),
        pack_unit=m.pack_unit, coverage_m2=num(m.coverage_m2), consumption_m2=num(m.consumption_m2), brand=m.brand,
        width_mm=m.width_mm, height_mm=m.height_mm, door_kind=m.door_kind, door_use=m.door_use,
        window_opening=m.window_opening, frame_material=m.frame_material, glazing=m.glazing,
        cable_mm2=num(m.cable_mm2), panel_modules=m.panel_modules, smeta_key=m.smeta_key,
        volume_l=m.volume_l, body_material=m.body_material, sections=m.sections, heat_w=m.heat_w,
        created_at=m.created_at,
    )


def _clean_name(name: str) -> str:
    name = name.strip()
    if not name or len(name) > 200:
        raise bad("Nomi 1–200 belgi bo'lishi kerak")
    return name


def _check_price(price: int) -> None:
    if not MIN_PRICE_UZS <= price <= MAX_PRICE_UZS:
        raise bad("Narx 1 000 – 20 000 000 so'm oralig'ida bo'lishi kerak")


def _kind_or_422(category: str | None) -> SellerKind:
    kind = seller_kind(category)
    if kind is None:
        raise bad("category plitka, parket, laminat, boyoq, eshik, deraza, natyajnoy, gipsokarton, profil, led_lenta, galtel, rozetka, vyklyuchatel, kabel, shchit, chiroq, smesitel, sifon, sochiq_quritgich, boyler, installyatsiya, santex_qism, plintus, radiator, suvoq, shpatlyovka, grunt, plitka_yelimi, zatirka, gidro_mastika, gidro_lenta, skinali, styajka yoki silikon bo'lishi kerak")
    return kind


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


@router.get("", response_model=list[SellerMaterialOut], summary="The caller's own tile, parquet and paint, every status")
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
             summary="Add a tile, a parquet/laminate or a paint to the caller's shop; it waits for an admin")
async def create_material(
    request: Request,
    current_user: CurrentUser,
    db: DbSession,
    file: UploadFile | None = None,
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
    color_hex: str | None = Form(default=None),
    pack_qty: float | None = Form(default=None),
    pack_unit: str | None = Form(default=None),
    coverage_m2: float | None = Form(default=None),
    consumption_m2: float | None = Form(default=None),
    brand: str | None = Form(default=None),
    width_mm: int | None = Form(default=None),
    height_mm: int | None = Form(default=None),
    door_kind: str | None = Form(default=None),
    door_use: str | None = Form(default=None),
    window_opening: str | None = Form(default=None),
    frame_material: str | None = Form(default=None),
    glazing: int | None = Form(default=None),
    cable_mm2: float | None = Form(default=None),
    panel_modules: int | None = Form(default=None),
    volume_l: int | None = Form(default=None),
    body_material: str | None = Form(default=None),
    sections: int | None = Form(default=None),
    heat_w: int | None = Form(default=None),
    smeta_key: str | None = Form(default=None),
) -> SellerMaterialOut:
    name = _clean_name(name)
    _check_price(price_uzs)
    kind = _kind_or_422(category)
    fields = kind_fields(kind, KindForm(
        finish=finish, tile_w_mm=tile_w_mm, tile_h_mm=tile_h_mm, surface=surface, thickness_mm=thickness_mm,
        face_w_mm=face_w_mm, face_h_mm=face_h_mm, color_hex=color_hex, pack_qty=pack_qty, pack_unit=pack_unit, coverage_m2=coverage_m2, consumption_m2=consumption_m2, brand=brand,
        width_mm=width_mm, height_mm=height_mm, door_kind=door_kind, door_use=door_use,
        window_opening=window_opening, frame_material=frame_material, glazing=glazing,
        cable_mm2=cable_mm2, panel_modules=panel_modules, smeta_key=smeta_key, volume_l=volume_l,
        body_material=body_material, sections=sections, heat_w=heat_w,
    ))
    if file is None and kind.photo_required:
        raise bad("Rasm kerak")
    store = await _require_approved_store(db, current_user)
    await _require_pending_room(db, store)
    key = None
    if file is not None:
        data = await read_wallpaper_image(file)
        key, _ = await _store_wallpaper_image(file, data, _FOLDER)

    m = Material(
        store_id=store.id, category=kind.category, name_uz=name, price_uzs=price_uzs,
        # Inactive until approved (approve turns it on): the admin products tab reads is_active.
        texture_key=key, image_url=public_url(key) if key else None, is_active=False, status="pending",
        uploaded_by=current_user.id, **fields,
    )
    db.add(m)
    await db.flush()
    await db.refresh(m, attribute_names=["created_at"])
    logger.info("seller_material_added", id=str(m.id), store_id=str(store.id), category=kind.category)
    return material_out(m, request)


@router.patch("/{material_id}", response_model=SellerMaterialOut, summary="Edit one of the caller's own materials")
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
    color_hex: str | None = Form(default=None),
    pack_qty: float | None = Form(default=None),
    pack_unit: str | None = Form(default=None),
    coverage_m2: float | None = Form(default=None),
    consumption_m2: float | None = Form(default=None),
    brand: str | None = Form(default=None),
    width_mm: int | None = Form(default=None),
    height_mm: int | None = Form(default=None),
    door_kind: str | None = Form(default=None),
    door_use: str | None = Form(default=None),
    window_opening: str | None = Form(default=None),
    frame_material: str | None = Form(default=None),
    glazing: int | None = Form(default=None),
    cable_mm2: float | None = Form(default=None),
    panel_modules: int | None = Form(default=None),
    volume_l: int | None = Form(default=None),
    body_material: str | None = Form(default=None),
    sections: int | None = Form(default=None),
    heat_w: int | None = Form(default=None),
    smeta_key: str | None = Form(default=None),
) -> SellerMaterialOut:
    store, m = await _own_row(db, current_user, material_id)
    if file is not None and m.status == "approved":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Tasdiqlangan mahsulot rasmini almashtirib bo'lmaydi")
    old_kind = _kind_or_422(m.category)
    kind = _kind_or_422(category if category is not None else m.category)
    if kind.family != old_kind.family:
        raise bad("Mahsulot turini boshqasiga aylantirib bo'lmaydi, yangisini qo'shing")
    if name is not None:
        name = _clean_name(name)
    if price_uzs is not None:
        _check_price(price_uzs)

    def stored(field: str):
        v = getattr(m, field)
        return float(v) if field in _DECIMALS and v is not None else v

    sent = {"finish": finish, "tile_w_mm": tile_w_mm, "tile_h_mm": tile_h_mm, "surface": surface,
            "thickness_mm": thickness_mm, "face_w_mm": face_w_mm, "face_h_mm": face_h_mm, "color_hex": color_hex, "pack_qty": pack_qty, "pack_unit": pack_unit,
            "coverage_m2": coverage_m2, "consumption_m2": consumption_m2, "brand": brand, "width_mm": width_mm, "height_mm": height_mm,
            "door_kind": door_kind, "door_use": door_use, "window_opening": window_opening,
            "frame_material": frame_material, "glazing": glazing, "cable_mm2": cable_mm2,
            "panel_modules": panel_modules, "volume_l": volume_l,
            "body_material": body_material, "sections": sections, "heat_w": heat_w}
    # An empty optional field reaches us as None, the same as one not sent: a brand, coverage or
    # (a door's or window's) colour sent empty is the seller clearing it; so is a radiator's heat
    # output, and its sections or size when it turns from sectional to a steel panel or back.
    raw = await request.form()
    cleared = {f for f in ("brand", "coverage_m2", "consumption_m2", "color_hex", "heat_w", "sections", "width_mm", "height_mm") if f in raw and not str(raw[f]).strip()}
    form = KindForm(**{f: None if f in cleared else sent[f] if sent[f] is not None else stored(f)
                     for f in KIND_FIELDS}, smeta_key=smeta_key if smeta_key is not None else m.smeta_key)
    fields = kind_fields(kind, form)
    after = {"category": kind.category, "price_uzs": price_uzs if price_uzs is not None else m.price_uzs, **fields}
    reviewed = ("category", "price_uzs", *kind.reviewed)
    reviewed_change = any(after[f] != stored(f) for f in reviewed)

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
    if file is not None and m.status == "approved":
        describe_material_after_commit(db, m)
    logger.info("seller_material_updated", id=str(m.id), resubmitted=resubmit)
    return material_out(m, request)


# Numeric columns, read back as Decimal: compared and re-validated as float.
_DECIMALS = ("thickness_mm", "pack_qty", "coverage_m2", "consumption_m2", "cable_mm2")


@router.delete("/{material_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete one of the caller's own materials")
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
