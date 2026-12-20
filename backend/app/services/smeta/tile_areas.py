"""Which walls are tiled and the wall areas a tile band covers (spec 2026-11-10).

Split out of app/services/smeta.py (2026-12-20) without any change to the code."""
from __future__ import annotations

from typing import TYPE_CHECKING

from app.services.smeta.helpers import _design_state, _float, _to_metres

if TYPE_CHECKING:
    from app.models.room import Room


# ---------------------------------------------------------------------------
# Wall tile (spec 2026-11-10)
# ---------------------------------------------------------------------------

def _is_tile(covering: object) -> bool:
    """A wall tile covering: the studio stores it as a ``texture`` with ``finish: "tile"``."""
    return isinstance(covering, dict) and covering.get("kind") == "texture" and covering.get("finish") == "tile"


TILE_BAND_MIN_M = 0.3


def _tile_band_m(covering: dict, ceiling_h_m: float) -> float:
    """How high the tile goes on its wall, metres from the floor: the covering's ``tileHeightMm``
    (never under 30 cm, never past the ceiling), or the ceiling when it has none."""
    mm = covering.get("tileHeightMm")
    if isinstance(mm, (int, float)) and not isinstance(mm, bool) and mm > 0:
        return min(ceiling_h_m, max(TILE_BAND_MIN_M, mm / 1000))
    return ceiling_h_m


def _opening_span_m(element: dict) -> tuple[float, float, float]:
    """An opening's width and its bottom and top above the floor, metres."""
    width = _to_metres(float(element.get("width", 0) or 0))
    bottom = max(0.0, _to_metres(float(element.get("sill_height", 0) or 0)))
    return width, bottom, bottom + _to_metres(float(element.get("height", 0) or 0))


def _band_opening_m2(element: dict, band_m: float) -> float:
    """The part of an opening between the floor and ``band_m``: what a tile band loses to it."""
    width, bottom, top = _opening_span_m(element)
    return width * max(0.0, min(top, band_m) - bottom)


def _tiled_walls(room: "Room") -> list[tuple[str, dict, dict, float]]:
    """(wall id, wall, covering, length m) of every wall whose covering (its own, else ALL) is tile."""
    geometry: dict = room.geometry or {}
    wall_coverings: dict = _design_state(room).get("wallCoverings", {})
    out = []
    for wall in geometry.get("walls", []) or []:
        wall_key = str(wall.get("id", ""))
        covering = wall_coverings.get(wall_key) or wall_coverings.get("ALL")
        length = _to_metres(float(wall.get("length", 0) or 0))
        if _is_tile(covering) and length > 0:
            out.append((wall_key, wall, covering, length))
    return out


def _tile_wall_areas(room: "Room") -> list[tuple[str, float]]:
    """(wall id, net m² of tile) per tiled wall: its length by the tile band, less the part of
    each door and window inside the band."""
    ceiling_h_m = _to_metres(_float(room.ceiling_h, 2.7))
    out = []
    for wall_key, wall, covering, length in _tiled_walls(room):
        band = _tile_band_m(covering, ceiling_h_m)
        openings = sum(_band_opening_m2(el, band) for el in wall.get("elements", []) or [] if isinstance(el, dict))
        out.append((wall_key, max(0.0, length * band - openings)))
    return out


def _tile_above_areas(room: "Room") -> list[tuple[str, float]]:
    """(wall id, m²) of each tiled wall ABOVE its tile band, the part that is painted; walls tiled
    to the ceiling are left out."""
    ceiling_h_m = _to_metres(_float(room.ceiling_h, 2.7))
    out = []
    for wall_key, wall, covering, length in _tiled_walls(room):
        band = _tile_band_m(covering, ceiling_h_m)
        if band >= ceiling_h_m - 1e-9:
            continue
        above = 0.0
        for el in wall.get("elements", []) or []:
            if isinstance(el, dict):
                width, bottom, top = _opening_span_m(el)
                above += width * max(0.0, min(top, ceiling_h_m) - max(bottom, band))
        out.append((wall_key, max(0.0, length * (ceiling_h_m - band) - above)))
    return out
