from __future__ import annotations

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class WallpaperUpdate(BaseModel):
    """All fields optional — a PATCH only touches what's supplied. The image
    itself isn't editable here — delete and re-upload instead, same reasoning
    as FurnitureUpdate."""

    name: str | None = Field(default=None, min_length=1, max_length=120)
    store_id: UUID | None = None
    price_uzs: int | None = Field(default=None, ge=0)
    description: str | None = None
    width_cm: float | None = Field(default=None, gt=0)
    height_cm: float | None = Field(default=None, gt=0)
    rapport_cm: float | None = Field(default=None, gt=0)
    total_length_m: float | None = Field(default=None, gt=0)
    # «Fotoni tekislash»: even out a photo's own light (app.services.wallpaper_photo).
    flattened: bool | None = None


class WallpaperOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    # Design-panel scope bucket (oboy|suvoq|shpaklovka|pol); null for legacy
    # rows predating scoping.
    kind: str | None
    store_id: UUID | None
    store_name: str | None
    price_uzs: int | None
    description: str | None
    width_cm: float | None
    height_cm: float | None
    # How tall one repeat of the pattern is (cm), when the shop gave it: the Studio repeats the
    # photo down the wall at this height. Null: the photo's own aspect, as before.
    rapport_cm: float | None = None
    total_length_m: float | None
    # Absolute URL — the client loads it straight into a WebGL texture, so it
    # cannot be relative to the frontend origin.
    url: str
    # The seller's photo before cleanup, when one was kept (absolute, like url).
    original_url: str | None = None
    content_type: str
    size_bytes: int
    status: str
    moderation_note: str | None
    created_at: datetime
    # «Fotoni tekislash» is on: the picture at `url` is the photo with its own light evened out.
    flattened: bool = False
    # The shop's brightness slider, 0.6–1.8 (1 = as is), already applied to the picture at `url`
    # (spec 2026-12-19-wallpaper-brightness, app.services.wallpaper_tone).
    brightness: float = 1.0
    # The picture without the brightness step, for a live preview of another value; null at 1
    # (`url` is that picture then).
    brightness_base_url: str | None = None
    # The server's suggested brightness for this picture (spec 2026-12-20-wallpaper-auto-brightness);
    # null for wallpapers added before the suggestion existed.
    brightness_auto: float | None = None
    # `brightness` is that suggestion (it follows the photo if it is evened out later), not a value
    # the shop chose.
    brightness_is_auto: bool = False
