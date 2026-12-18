"""Admins approve or reject what sellers submit: shop applications and 3D models.

Approving makes the row live (``is_active``); rejecting keeps it hidden and gives
the seller a reason. The public catalog already filters on ``is_active`` and
caches for ten minutes, so each decision also drops the affected cache.
"""
from __future__ import annotations

import uuid as uuid_module

import structlog
from fastapi import APIRouter, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.api.v1.deps import AdminUser, DbSession
from app.models.furniture import Furniture
from app.models.material import Material
from app.models.store import Store
from app.models.usta import Usta
from app.models.wallpaper import Wallpaper
from app.routers.admin_catalog import _invalidate_after_commit
from app.services.product_describe_queue import describe_material_after_commit, enqueue_describe_after_commit
from app.routers.seller import _HIDDEN_BY_SHOP, _out as _furniture_out
from app.routers.wallpapers import _out as _wallpaper_out
from app.routers.seller_materials import material_out
from app.schemas.seller import (
    PendingFurnitureOut,
    PendingMaterialOut,
    PendingOut,
    PendingStoreOut,
    PendingWallpaperOut,
    RejectIn,
)
from app.schemas.usta_profile import PendingUstaOut

logger = structlog.get_logger(__name__)

router = APIRouter(prefix="/admin/moderation", tags=["admin-moderation"])


@router.get("/pending", response_model=PendingOut, summary="Shop applications and models waiting for review")
async def pending(request: Request, admin: AdminUser, db: DbSession) -> PendingOut:
    stores = (await db.execute(
        select(Store).where(Store.status == "pending").order_by(Store.created_at)
    )).scalars().all()
    models = (await db.execute(
        select(Furniture).options(selectinload(Furniture.store))
        .where(Furniture.status == "pending").order_by(Furniture.created_at)
    )).scalars().all()
    ustalar = (await db.execute(
        select(Usta).where(Usta.status == "pending").order_by(Usta.created_at)
    )).scalars().all()
    wallpapers = (await db.execute(
        select(Wallpaper).options(selectinload(Wallpaper.store))
        .where(Wallpaper.status == "pending").order_by(Wallpaper.created_at)
    )).scalars().all()
    materials = (await db.execute(
        select(Material).options(selectinload(Material.store))
        .where(Material.status == "pending").order_by(Material.created_at)
    )).scalars().all()
    return PendingOut(
        stores=[PendingStoreOut.model_validate(s, from_attributes=True) for s in stores],
        ustalar=[PendingUstaOut.model_validate(u, from_attributes=True) for u in ustalar],
        furniture=[
            PendingFurnitureOut(
                **_furniture_out(f, request).model_dump(),
                store_id=f.store_id,
                store_name=f.store.name if f.store else None,
            )
            for f in models
        ],
        wallpapers=[PendingWallpaperOut(**_wallpaper_out(w, request).model_dump()) for w in wallpapers],
        materials=[
            PendingMaterialOut(
                **material_out(m, request).model_dump(),
                store_id=m.store_id,
                store_name=m.store.name if m.store else None,
            )
            for m in materials
        ],
    )


async def _store(db: DbSession, store_id: uuid_module.UUID) -> Store:
    s = (await db.execute(select(Store).where(Store.id == store_id))).scalar_one_or_none()
    if s is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Do'kon topilmadi")
    return s


async def _usta(db: DbSession, usta_id: uuid_module.UUID) -> Usta:
    u = (await db.execute(select(Usta).where(Usta.id == usta_id))).scalar_one_or_none()
    if u is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Usta topilmadi")
    return u


async def _model(db: DbSession, furniture_id: uuid_module.UUID) -> Furniture:
    f = (await db.execute(select(Furniture).where(Furniture.id == furniture_id))).scalar_one_or_none()
    if f is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Model topilmadi")
    return f


async def _wallpaper(db: DbSession, wallpaper_id: uuid_module.UUID) -> Wallpaper:
    w = (await db.execute(select(Wallpaper).where(Wallpaper.id == wallpaper_id))).scalar_one_or_none()
    if w is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Oboy topilmadi")
    return w


def _must_be_pending(w: Wallpaper) -> None:
    """Only a wallpaper awaiting review can be decided; a shop-hidden or already
    approved one is changed through the admin wallpaper endpoints instead."""
    if w.status != "pending":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Bu oboy tekshiruvni kutmayapti")


def _decide_status(row, approved: bool, note: str | None) -> None:
    """The decision itself, for rows that have no ``is_active`` (wallpapers)."""
    row.status = "approved" if approved else "rejected"
    row.moderation_note = None if approved else note


def _decide(row, approved: bool, note: str | None) -> None:
    _decide_status(row, approved, note)
    row.is_active = approved


@router.post("/stores/{store_id}/approve", status_code=status.HTTP_204_NO_CONTENT)
async def approve_store(store_id: uuid_module.UUID, admin: AdminUser, db: DbSession) -> None:
    store = await _store(db, store_id)
    _decide(store, True, None)
    await db.flush()
    _invalidate_after_commit(db, "stores:")
    logger.info("store_approved", id=str(store_id), admin_id=str(admin.id))


@router.post("/stores/{store_id}/reject", status_code=status.HTTP_204_NO_CONTENT)
async def reject_store(store_id: uuid_module.UUID, body: RejectIn, admin: AdminUser, db: DbSession) -> None:
    store = await _store(db, store_id)
    _decide(store, False, body.note.strip())
    await db.flush()
    _invalidate_after_commit(db, "stores:")
    _invalidate_after_commit(db, "furniture:")
    logger.info("store_rejected", id=str(store_id), admin_id=str(admin.id))


@router.post("/furniture/{furniture_id}/approve", status_code=status.HTTP_204_NO_CONTENT)
async def approve_furniture(furniture_id: uuid_module.UUID, admin: AdminUser, db: DbSession) -> None:
    f = await _model(db, furniture_id)
    _decide(f, True, None)
    await db.flush()
    _invalidate_after_commit(db, "furniture:")
    logger.info("model_approved", id=str(furniture_id), admin_id=str(admin.id))


@router.post("/furniture/{furniture_id}/reject", status_code=status.HTTP_204_NO_CONTENT)
async def reject_furniture(furniture_id: uuid_module.UUID, body: RejectIn, admin: AdminUser, db: DbSession) -> None:
    f = await _model(db, furniture_id)
    _decide(f, False, body.note.strip())
    await db.flush()
    _invalidate_after_commit(db, "furniture:")
    logger.info("model_rejected", id=str(furniture_id), admin_id=str(admin.id))


@router.post("/wallpapers/{wallpaper_id}/approve", status_code=status.HTTP_204_NO_CONTENT)
async def approve_wallpaper(wallpaper_id: uuid_module.UUID, admin: AdminUser, db: DbSession) -> None:
    w = await _wallpaper(db, wallpaper_id)
    _must_be_pending(w)
    _decide_status(w, True, None)
    await db.flush()
    # Live now: described for the AI designer (a seller's oboy only; the task checks).
    enqueue_describe_after_commit(db, "oboy", str(w.id))
    logger.info("wallpaper_approved", id=str(wallpaper_id), admin_id=str(admin.id))


@router.post("/wallpapers/{wallpaper_id}/reject", status_code=status.HTTP_204_NO_CONTENT)
async def reject_wallpaper(wallpaper_id: uuid_module.UUID, body: RejectIn, admin: AdminUser, db: DbSession) -> None:
    w = await _wallpaper(db, wallpaper_id)
    _must_be_pending(w)
    note = body.note.strip()
    if note == _HIDDEN_BY_SHOP:  # reserved: it marks a shop's own removal
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Bu sabab matnini ishlatib bo'lmaydi")
    _decide_status(w, False, note)
    await db.flush()
    logger.info("wallpaper_rejected", id=str(wallpaper_id), admin_id=str(admin.id))


@router.post("/ustalar/{usta_id}/approve", status_code=status.HTTP_204_NO_CONTENT)
async def approve_usta(usta_id: uuid_module.UUID, admin: AdminUser, db: DbSession) -> None:
    usta = await _usta(db, usta_id)
    _decide(usta, True, None)
    usta.verified = True  # approving an application is what verifies a craftsman
    await db.flush()
    _invalidate_after_commit(db, "ustalar:")
    logger.info("usta_approved", id=str(usta_id), admin_id=str(admin.id))


@router.post("/ustalar/{usta_id}/reject", status_code=status.HTTP_204_NO_CONTENT)
async def reject_usta(usta_id: uuid_module.UUID, body: RejectIn, admin: AdminUser, db: DbSession) -> None:
    usta = await _usta(db, usta_id)
    _decide(usta, False, body.note.strip())
    usta.verified = False
    await db.flush()
    _invalidate_after_commit(db, "ustalar:")
    logger.info("usta_rejected", id=str(usta_id), admin_id=str(admin.id))


async def _material(db: DbSession, material_id: uuid_module.UUID) -> Material:
    m = (await db.execute(select(Material).where(Material.id == material_id))).scalar_one_or_none()
    if m is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Mahsulot topilmadi")
    if m.status != "pending":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Bu mahsulot tekshiruvni kutmayapti")
    return m


@router.post("/materials/{material_id}/approve", status_code=status.HTTP_204_NO_CONTENT)
async def approve_material(material_id: uuid_module.UUID, admin: AdminUser, db: DbSession) -> None:
    """A shop's tile or parquet goes live: the public list, the floor picker, estimates."""
    m = await _material(db, material_id)
    _decide(m, True, None)
    await db.flush()
    _invalidate_after_commit(db, "materials:")
    describe_material_after_commit(db, m)
    logger.info("material_approved", id=str(material_id), admin_id=str(admin.id))


@router.post("/materials/{material_id}/reject", status_code=status.HTTP_204_NO_CONTENT)
async def reject_material(material_id: uuid_module.UUID, body: RejectIn, admin: AdminUser, db: DbSession) -> None:
    m = await _material(db, material_id)
    # Rejecting leaves is_active alone: status alone keeps a rejected row from buyers.
    _decide_status(m, False, body.note.strip())
    await db.flush()
    logger.info("material_rejected", id=str(material_id), admin_id=str(admin.id))
