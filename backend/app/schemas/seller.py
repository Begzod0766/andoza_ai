from __future__ import annotations

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, Field, field_validator

from app.schemas.admin_catalog import (  # noqa: F401  (re-exported for the router)
    FURNITURE_CATEGORIES,
    PLACEMENTS,
    ROOM_TYPES,
    normalize_styles,
    parse_styles_form,
)
from app.schemas.auth import normalize_contact_phone
from app.schemas.store_location import StoreLocationIn
from app.schemas.usta_profile import PendingUstaOut
from app.schemas.wallpaper import WallpaperOut

_HEX_COLOR = r"^#[0-9A-Fa-f]{6}$"


def _strip(v: object) -> object:
    """Trim before the length rules run, so "   " counts as empty and is
    refused instead of being saved as ""."""
    return v.strip() if isinstance(v, str) else v


class StoreApply(StoreLocationIn):
    """A user's application to run a shop. The tier and status are never theirs to set."""

    name: str = Field(min_length=1, max_length=200)
    district: str | None = Field(default=None, max_length=100)
    phone: str | None = Field(default=None, max_length=20)
    telegram: str | None = Field(default=None, max_length=100)
    logo_color: str | None = Field(default=None, pattern=_HEX_COLOR)

    @field_validator("name", mode="before")
    @classmethod
    def _strip_name(cls, v: object) -> object:
        return _strip(v)

    @field_validator("phone")
    @classmethod
    def _phone(cls, v: str | None) -> str | None:
        return normalize_contact_phone(v)


class SellerStoreUpdate(StoreLocationIn):
    """All optional: a PATCH changes only what is sent."""

    name: str | None = Field(default=None, min_length=1, max_length=200)
    district: str | None = Field(default=None, max_length=100)
    phone: str | None = Field(default=None, max_length=20)
    telegram: str | None = Field(default=None, max_length=100)
    logo_color: str | None = Field(default=None, pattern=_HEX_COLOR)

    @field_validator("name", mode="before")
    @classmethod
    def _strip_name(cls, v: object) -> object:
        return _strip(v)

    @field_validator("phone")
    @classmethod
    def _phone(cls, v: str | None) -> str | None:
        return normalize_contact_phone(v)


class SellerStoreOut(BaseModel):
    id: UUID
    name: str
    district: str | None
    phone: str | None
    telegram: str | None
    address: str | None = None
    landmark: str | None = None
    lat: float | None = None
    lng: float | None = None
    logo_color: str | None
    partner_tier: str
    status: str
    moderation_note: str | None
    is_active: bool
    created_at: datetime

    model_config = {"from_attributes": True}


class SellerFurnitureUpdate(BaseModel):
    """What a seller may change on a model after upload. The GLB itself is not
    replaceable — delete and upload again, which sends it back through approval."""

    name_uz: str | None = Field(default=None, min_length=1, max_length=200)
    category: str | None = None
    room_type: str | None = None
    styles: list[str] | None = None
    placement: str | None = None
    price_uzs: int | None = Field(default=None, ge=0)
    footprint_w: float | None = Field(default=None, ge=0.01, le=2000)
    footprint_d: float | None = Field(default=None, ge=0.01, le=2000)
    height_cm: float | None = Field(default=None, ge=0.01, le=1000)
    # Hide an approved model from the catalog, or show it again.
    is_active: bool | None = None


class SellerFurnitureOut(BaseModel):
    id: UUID
    category: str
    room_type: str | None
    styles: list[str] = []
    styles_source: str | None = None
    placement: str
    model_yaw: int
    name_uz: str
    price_uzs: int | None
    glb_url: str | None
    thumbnail_url: str | None
    footprint_w: float | None
    footprint_d: float | None
    height_cm: float | None = None
    is_active: bool
    status: str
    moderation_note: str | None
    created_at: datetime


class SellerFurniturePage(BaseModel):
    items: list[SellerFurnitureOut]
    total: int
    page: int
    per_page: int


class RejectIn(BaseModel):
    note: str = Field(min_length=1, max_length=300)

    @field_validator("note", mode="before")
    @classmethod
    def _strip_note(cls, v: object) -> object:
        return _strip(v)


class PendingStoreOut(SellerStoreOut):
    owner_user_id: UUID | None


class PendingFurnitureOut(SellerFurnitureOut):
    store_id: UUID | None
    store_name: str | None


class PendingWallpaperOut(WallpaperOut):
    """A shop's wallpaper in the review queue (``store_name`` is already on the base)."""


class PendingOut(BaseModel):
    stores: list[PendingStoreOut]
    furniture: list[PendingFurnitureOut]
    # Craftsman applications. Defaulted so a client that predates them still parses.
    ustalar: list[PendingUstaOut] = []
    wallpapers: list[PendingWallpaperOut] = []
    # Shops' tile and parquet/laminate (2026-12-12); defaulted for older clients.
    materials: list["PendingMaterialOut"] = []


class SellerMaterialOut(BaseModel):
    id: UUID
    category: str
    name: str
    price_uzs: int
    image_url: str | None
    status: str
    moderation_note: str | None
    finish: str | None
    tile_w_mm: int | None
    tile_h_mm: int | None
    surface: str | None
    thickness_mm: float | None
    # Board only: the real floor area, mm, its photo shows (Material.face_w_mm/face_h_mm).
    face_w_mm: int | None = None
    face_h_mm: int | None = None
    # Paint (2026-12-14): sold by the can, `price_uzs` is the can's price.
    unit: str | None = None
    color_hex: str | None = None
    pack_qty: float | None = None
    pack_unit: str | None = None
    coverage_m2: float | None = None
    consumption_m2: float | None = None
    brand: str | None = None
    # Door / window (2026-12-14): its size in mm, a door's kind and use, a window's scheme,
    # frame and panes; `price_uzs` is per piece.
    width_mm: int | None = None
    height_mm: int | None = None
    door_kind: str | None = None
    door_use: str | None = None
    window_opening: str | None = None
    frame_material: str | None = None
    glazing: int | None = None
    # Electrical (2026-12-14): the estimate line it prices (a socket's or a light's variant), a
    # cable's core section in mm², a panel's module count.
    smeta_key: str | None = None
    cable_mm2: float | None = None
    panel_modules: int | None = None
    # Plumbing (2026-12-14): a water heater's tank, litres.
    volume_l: int | None = None
    # Skirting and radiators (2026-12-14): the body, a radiator's sections and heat output, W.
    body_material: str | None = None
    sections: int | None = None
    heat_w: int | None = None
    created_at: datetime


class PendingMaterialOut(SellerMaterialOut):
    """A shop's tile, parquet or paint in the review queue."""

    store_id: UUID
    store_name: str | None = None


PendingOut.model_rebuild()
