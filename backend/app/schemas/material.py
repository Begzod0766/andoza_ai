from __future__ import annotations

from uuid import UUID

from pydantic import BaseModel


class MaterialOut(BaseModel):
    id: UUID
    store_id: UUID
    category: str
    name_uz: str
    unit: str
    price_uzs: int
    color_hex: str | None
    texture_key: str | None
    pbr_roughness: float
    image_url: str | None = None
    roll_width_cm: float | None = None
    roll_length_m: float | None = None
    pack_qty: float | None = None
    pack_unit: str | None = None
    smeta_key: str | None = None
    # Tile: glossy|matte, size in mm (short side first), pol|devor|both. Boards: thickness.
    finish: str | None = None
    tile_w_mm: int | None = None
    tile_h_mm: int | None = None
    surface: str | None = None
    thickness_mm: float | None = None
    # Real floor area, mm, a board's face photo shows (Material.face_w_mm); null for tiles.
    face_w_mm: int | None = None
    face_h_mm: int | None = None
    # The tile/board's own face photo (a shop's upload, or a face cut for a catalogue row), for the Studio's 3D surface (Material.texture_url).
    texture_url: str | None = None
    # A shop's own paint (2026-12-14): the maker, and the m² one litre/kg (pack_unit) covers in one coat.
    brand: str | None = None
    coverage_m2: float | None = None
    consumption_m2: float | None = None
    # A shop door or window (2026-12-14): its size in mm, which the Studio matches against an
    # opening; a door's kind and use, a window's opening scheme, frame material and panes.
    width_mm: int | None = None
    height_mm: int | None = None
    door_kind: str | None = None
    door_use: str | None = None
    window_opening: str | None = None
    frame_material: str | None = None
    glazing: int | None = None
    # A shop's electrical product (2026-12-14): a cable's core section, mm², a panel's modules.
    cable_mm2: float | None = None
    panel_modules: int | None = None
    # A shop's water heater (2026-12-14): its tank, litres.
    volume_l: int | None = None
    # A shop's skirting board or radiator (2026-12-14): its body, a radiator's sections and heat output, W.
    body_material: str | None = None
    sections: int | None = None
    heat_w: int | None = None
    # Filled in by the public list, which loads the shop with each row.
    store_name: str | None = None

    model_config = {"from_attributes": True}


class PaginatedMaterials(BaseModel):
    items: list[MaterialOut]
    total: int
    page: int
    per_page: int
