"""Demolition, screed and debris (2026-12-06, part C): what the client ticks in the studio.

Split out of app/services/smeta.py (2026-12-20) without any change to the code."""
from __future__ import annotations

import math
from typing import TYPE_CHECKING

from app.services.smeta.constants import EXTRAS_NORM_NOTE
from app.services.smeta.models import ComputedLine
from app.services.smeta.helpers import (
    _design_state,
    _finish_work_line,
    _float,
    _make_line,
    _shop,
    _to_metres,
)
from app.services.smeta.tile_areas import _band_opening_m2, TILE_BAND_MIN_M
from app.services.smeta.wall_prep import _bag_from_shop

if TYPE_CHECKING:
    from app.models.material import Material
    from app.models.room import Room


# ---------------------------------------------------------------------------
# Demolition, screed and debris (2026-12-06, part C): what the client ticks in the studio
# ---------------------------------------------------------------------------

_WALL_STRIP = {
    "paint_wallpaper": ("Ish: devordan eski oboy yoki bo'yoqni olib tashlash", "work_strip_wall_finish_m2_uzs"),
    "tile": ("Ish: devordan eski plitkani ko'chirish", "work_strip_wall_tile_m2_uzs"),
}
_FLOOR_STRIP = {
    "board": ("Ish: poldan eski laminat yoki linoleumni olib tashlash", "work_strip_floor_board_m2_uzs"),
    "tile": ("Ish: poldan eski plitkani ko'chirish", "work_strip_floor_tile_m2_uzs"),
}
SCREED_MM_MIN, SCREED_MM_MAX = 30, 100


def screed_thickness_mm(room: "Room") -> float | None:
    """The floor screed ticked in the studio's Pol stage (designState.screed.thicknessMm), in mm,
    held to 3-10 cm; None when none was chosen or it cannot be read."""
    screed = _design_state(room).get("screed")
    if not isinstance(screed, dict):
        return None
    mm = screed.get("thicknessMm")
    if isinstance(mm, bool) or not isinstance(mm, (int, float)) or not math.isfinite(mm) or mm <= 0:
        return None
    return float(min(SCREED_MM_MAX, max(SCREED_MM_MIN, mm)))


def _strip_band_m(heights: dict, wall_id: str, ceiling_h_m: float) -> float | None:
    """How high the old tile goes on a wall, metres (its own wallStripHeightMm, else "ALL"; never
    under 30 cm, never past the ceiling); None when no usable height was given: the whole wall."""
    mm = heights[wall_id] if wall_id in heights else heights.get("ALL")
    if isinstance(mm, bool) or not isinstance(mm, (int, float)) or not math.isfinite(mm) or mm <= 0:
        return None
    return min(ceiling_h_m, max(TILE_BAND_MIN_M, mm / 1000))


def _wall_strip_areas(room: "Room") -> dict[str, float]:
    """{"paint_wallpaper"|"tile": net m²} of the walls whose old finish comes off
    (designState.demolition.walls, keyed by wall id or "ALL"; a wall's own key wins over "ALL",
    so no wall is counted twice). Net of the wall's doors and windows."""
    demolition = _design_state(room).get("demolition")
    walls_pick = demolition.get("walls") if isinstance(demolition, dict) else None
    if not isinstance(walls_pick, dict):
        return {}
    ceiling_h_m = _to_metres(_float(room.ceiling_h, 2.7))
    heights = demolition.get("wallStripHeightMm")
    strip_heights = heights if isinstance(heights, dict) else {}
    out: dict[str, float] = {}
    for wall in (room.geometry or {}).get("walls", []) or []:
        wall_id = str(wall.get("id", ""))
        kind = walls_pick[wall_id] if wall_id in walls_pick else walls_pick.get("ALL")
        if kind not in _WALL_STRIP:
            continue
        length_m = _to_metres(float(wall.get("length", 0) or 0))
        band_m = _strip_band_m(strip_heights, wall_id, ceiling_h_m) if kind == "tile" else None
        if band_m is not None:
            openings = sum(_band_opening_m2(el, band_m) for el in wall.get("elements", []) or [])
            area = length_m * band_m - openings
        else:
            openings = sum(
                _to_metres(float(el.get("width", 0) or 0)) * _to_metres(float(el.get("height", 0) or 0))
                for el in wall.get("elements", []) or []
            )
            area = length_m * ceiling_h_m - openings
        out[kind] = out.get(kind, 0.0) + max(0.0, area)
    return out


def _screed_mix_line(floor_m2: float, thickness_mm: float, shop: "Material | None") -> ComputedLine:
    """The dry screed mix by the bag for *thickness_mm*: a shop's product tagged «styajka» that
    says its kg per bag, else the norm bag at the norm price, approximate."""
    from app.services.norm_overrides import merged

    n = merged("extra_works")
    cm = thickness_mm / 10
    kg_m2 = float(n["screed_kg_m2_per_cm"]) * cm
    kg = floor_m2 * kg_m2
    bag = _bag_from_shop(shop)
    bag_kg, price = bag if bag else (float(n["screed_bag_kg"]), int(n["screed_bag_uzs"]))
    bags = max(1, math.ceil(round(kg / bag_kg, 6)))
    return _make_line(
        label=f"Styajka aralashmasi: {shop.name_uz}" if bag else "Styajka aralashmasi",
        formula=f"{floor_m2:.2f} m² × {kg_m2:g} kg/m² ({cm:g} sm) = {kg:.1f} kg → {bags} qop ({bag_kg:g} kg)",
        qty=bags, unit="qop", price_uzs=price, category="styajka",
        is_approximate=not bag, warning=None if bag else EXTRAS_NORM_NOTE,
        **(_shop(shop) if bag else {}),
    )


def _extra_work_lines(room: "Room", catalog: "dict | None" = None) -> list[ComputedLine]:
    """Stripping the old wall and floor finish, a floor screed with its mix, and carting the debris
    away: only what the client chose in the studio, whatever stage the room is at (2026-12-06)."""
    def work(label: str, qty: float, key: str, category: str) -> ComputedLine | None:
        return _finish_work_line(label, qty, "m²", key, category, file="extra_works")

    floor_m2 = _float(room.floor_area)
    lines: list[ComputedLine | None] = []
    for kind, area in _wall_strip_areas(room).items():
        label, key = _WALL_STRIP[kind]
        lines.append(work(label, area, key, "demontaj"))
    demolition = _design_state(room).get("demolition")
    floor_kind = demolition.get("floor") if isinstance(demolition, dict) else None
    if floor_kind in _FLOOR_STRIP:
        label, key = _FLOOR_STRIP[floor_kind]
        lines.append(work(label, floor_m2, key, "demontaj"))
    stripped = any(ln is not None for ln in lines)
    thickness = screed_thickness_mm(room)
    if thickness is not None and floor_m2 > 0:
        lines.append(_screed_mix_line(floor_m2, thickness, (catalog or {}).get("styajka")))
        lines.append(work("Ish: styajka quyish", floor_m2, "work_screed_m2_uzs", "styajka"))
    if stripped:
        lines.append(work("Qurilish chiqindisini olib chiqish", floor_m2, "work_debris_m2_uzs", "chiqindi"))
    return [ln for ln in lines if ln is not None]
