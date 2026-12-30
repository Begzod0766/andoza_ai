from __future__ import annotations

from uuid import UUID

from pydantic import BaseModel


class FurnitureOut(BaseModel):
    id: UUID
    store_id: UUID | None
    store_name: str | None
    category: str
    room_type: str | None
    placement: str
    model_yaw: int = 0
    name_uz: str
    price_estimated: bool = False
    # Resolve saved rooms containing a QA model without recommending it to new users.
    studio_fixture: bool = False
    price_uzs: int | None
    # Resolved absolute URLs — the client loads glb_url straight into the
    # studio's 3D scene, so it can't be a bare storage key.
    glb_url: str | None
    thumbnail_url: str | None
    footprint_w: float | None
    footprint_d: float | None
    height_cm: float | None = None
    exact_size: bool = False
    styles: list[str] = []


class PaginatedFurniture(BaseModel):
    items: list[FurnitureOut]
    total: int
    page: int
    per_page: int


class ModelCreditOut(BaseModel):
    """One catalogue model whose licence (CC BY 4.0) asks for credit, for the /mualliflar page."""
    id: UUID
    name_uz: str
    room_type: str | None
    thumbnail_url: str | None
    title: str
    author: str
    source_url: str
    license: str
    license_url: str


class StoreOut(BaseModel):
    id: UUID
    name: str
    district: str | None
    phone: str | None
    telegram: str | None
    address: str | None = None
    lat: float | None = None
    lng: float | None = None
    logo_color: str | None
    partner_tier: str

    model_config = {"from_attributes": True}


class RegionOut(BaseModel):
    name: str
    code: str
    districts: list[str]
