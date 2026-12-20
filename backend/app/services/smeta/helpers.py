"""Internal helpers shared by every part of the estimate: numbers, room geometry, line building,
the shop product a line is priced from.

Split out of app/services/smeta.py (2026-12-20) without any change to the code."""
from __future__ import annotations

import math
from typing import TYPE_CHECKING

from app.services.smeta.constants import DOOR_WIDTH_DEFAULT_M
from app.services.smeta.models import ComputedLine

if TYPE_CHECKING:
    from app.models.material import Material
    from app.models.room import Room


# ---------------------------------------------------------------------------
# Internal helpers
# ---------------------------------------------------------------------------

def _float(value: object, default: float = 0.0) -> float:
    """Safely coerce SQLAlchemy Numeric / Decimal to Python float."""
    if value is None:
        return default
    return float(value)


def _to_metres(v: float) -> float:
    """Auto-convert mm → m when value looks like mm (> 100).

    Phase 5 will remove this heuristic and require metres throughout.
    For now, geometry from the frontend arrives in mm.
    """
    return v / 1000.0 if v > 100 else v


def _riser_footprint_m2(room: "Room") -> float:
    """Floor taken up by pipe-riser boxes found in the room's LiDAR scan.

    Only confident detections count (``room_scan.features``, see
    ``service_features``), and a feature the user dismissed is ignored. A box
    runs floor to ceiling, so nothing is laid under it: laminate and tile are
    measured on the floor minus this. Walls and ceiling are left alone — the
    box's own faces are finished like the wall, so the net wall area barely
    moves.
    """
    scan = getattr(room, "room_scan", None)
    features = scan.get("features") if isinstance(scan, dict) else None
    total = 0.0
    for f in features or []:
        if not isinstance(f, dict) or f.get("kind") != "riser" or f.get("confidence") != "high":
            continue
        if f.get("dismissed"):
            continue
        width, depth = _float(f.get("width")), _float(f.get("depth") or f.get("width"))
        if width > 0 and depth > 0:
            total += width * depth
    return total


def _floor_covering_area_m2(room: "Room") -> float:
    """Floor area that actually gets laminate / tile: the room's floor less riser boxes."""
    return max(0.0, _float(room.floor_area) - _riser_footprint_m2(room))


def _design_state(room: "Room") -> dict:
    """The studio's design blob, nested one level under room.state.

    StudioPage.handleSave persists ``{geometry, ceilingHeight, name,
    designState: {wallCoverings, floorType, ceiling, ...}, furniture,
    electricals, lights, layoutPos}`` — furniture/electricals/lights sit at
    the top level of room.state, but wallCoverings/ceiling/floorType are
    nested one level deeper, under "designState". Reading them straight off
    room.state (as this file used to) always found an empty dict in a real
    persisted room — never a fixture-shaped one — so paint/wallpaper/ceiling
    silently priced nothing for every real room, regardless of how correct
    the per-wall math below was.
    """
    state: dict = getattr(room, "state", None) or {}
    design_state = state.get("designState")
    if isinstance(design_state, dict):
        return design_state
    # Back-compat: a room.state with no "designState" key at all (the whole
    # smeta test suite's fixtures, and conceivably a legacy record) is
    # treated as already being the design state itself, so a flat
    # {"wallCoverings": {...}} still resolves.
    return state


def _make_line(
    *,
    label: str,
    formula: str,
    qty: int | float,
    unit: str,
    price_uzs: int,
    category: str = "",
    material_id: str | None = None,
    store_name: str | None = None,
    store_id: str | None = None,
    image_url: str | None = None,
    is_approximate: bool = False,
    warning: str | None = None,
    needs_ai_price: bool = False,
    ai_price_context: str | None = None,
) -> ComputedLine:
    """Build a ComputedLine with integer tiyin arithmetic for the subtotal."""
    qty_val: float = float(qty)
    # All monetary arithmetic in tiyin (UZS × 100) to avoid float rounding
    price_tiyin: int = round(float(price_uzs) * 100)
    subtotal_tiyin: int = round(qty_val * price_tiyin)
    subtotal_uzs: int = subtotal_tiyin // 100
    return ComputedLine(
        label=label,
        formula=formula,
        qty=qty_val,
        unit=unit,
        unit_price_uzs=int(price_uzs),
        subtotal_uzs=subtotal_uzs,
        category=category,
        material_id=material_id,
        store_name=store_name,
        store_id=store_id,
        image_url=image_url,
        is_approximate=is_approximate,
        warning=warning,
        needs_ai_price=needs_ai_price,
        ai_price_context=ai_price_context,
    )


def load_finish_work_norms() -> dict:
    """The finisher's prices for walls, floor and ceiling (finish_work_norms.json, 2026-12-05),
    laid over with the admin's values."""
    from app.services.norm_overrides import merged

    return merged("finish_work")


def _qty_text(qty: float) -> str:
    """A quantity as the estimate's lines show it: two decimals at most, no trailing zeros (20, 8.5, 45.63)."""
    return f"{qty:.2f}".rstrip("0").rstrip(".")


def _finish_work_line(
    label: str, qty: float, unit: str, norm_key: str, category: str,
    *, is_approximate: bool = False, warning: str | None = None, file: str = "finish_work",
) -> ComputedLine | None:
    """An «Ish: ...» line priced per m² (or m, or dona) of what its material line covers, from a
    norm file (finish_work_norms.json by default, 2026-12-05) laid over with the admin's values;
    ``norm_key`` may be a dotted path ("electrics.work_chase_m_uzs"). None when there is nothing
    to work."""
    from app.services.norm_overrides import merged

    qty = _round2(qty)
    if qty <= 0:
        return None
    node = load_finish_work_norms() if file == "finish_work" else merged(file)
    for part in norm_key.split("."):
        node = node[part]
    price = int(node)
    return _make_line(
        # «20 m² × 40 000 so'm», as the line's own quantity reads (phone QA 2026-12-06 #3: «20.00 m²»).
        label=label, formula=f"{_qty_text(qty)} {unit} × {price:,} so'm".replace(",", " "),
        qty=qty, unit=unit, price_uzs=price, category=category,
        is_approximate=is_approximate, warning=warning,
    )


def _door_widths_m(room: "Room") -> float:
    """Return total door width (metres) from geometry JSONB.

    Geometry format (from RoomGeometry schema):
        {"walls": [{"id": "A", "length": 4.0,
                    "elements": [{"type": "eshik", "width": 0.9, ...}]}]}

    Falls back to openings_count // 2 × 0.9 m when no explicit door data.
    """
    geometry: dict = room.geometry or {}
    walls = geometry.get("walls", [])
    total = sum(
        float(elem.get("width", DOOR_WIDTH_DEFAULT_M))
        for wall in walls
        for elem in wall.get("elements", [])
        if elem.get("type") == "eshik"
    )
    if total > 0:
        return total
    # Fallback: assume half of counted openings are doors. No forced
    # minimum of 1 — a room with openings_count=0 (or unset) genuinely has
    # zero doors, and used to have a phantom door width subtracted from its
    # plinth length regardless.
    door_count = (room.openings_count or 0) // 2
    return door_count * DOOR_WIDTH_DEFAULT_M


def _store_name(material: "Material") -> str | None:
    try:
        return material.store.name if material.store else None
    except Exception:
        return None


def _source(row: object) -> dict:
    """The line fields naming the shop a catalog row (Material, Furniture) belongs to and
    the product's photo: a Material's ``image_url``, a Furniture row's thumbnail."""
    # From the loaded shop row, like store_name: the two always name the same shop.
    store_id = getattr(getattr(row, "store", None), "id", None)
    image = getattr(row, "image_url", None)
    if not image:
        key = getattr(row, "thumbnail_key", None)
        if key:
            from app.core.storage import public_url

            image = public_url(str(key))
    return {
        "store_name": _store_name(row),
        "store_id": str(store_id) if store_id else None,
        "image_url": str(image) if image else None,
    }


def _named(name: str, pack: str) -> str:
    """A product's name with its pack size, unless the name already says it ("... 30 kg")."""
    return name if pack.lower() in name.lower() else f"{name} ({pack})"


# Units in which a shop sells one whole pack (a bag, a strip, a sheet) at one price.
_SOLD_BY_PACK_UNITS: frozenset[str] = frozenset({"qop", "dona", "komplekt", "rulon"})


def _pack_of(material: "Material | None", unit: str) -> float | None:
    """How much of *unit* ("kg", "m", "m2") one selling unit of *material* holds, when the
    product says so; None when it does not (the engine then keeps its own default)."""
    if material is None or getattr(material, "pack_unit", None) != unit:
        return None
    qty = _float(getattr(material, "pack_qty", None))
    return qty if qty > 0 else None


def _tile_boxes(need_m2: float, material: "Material | None", price_per_m2: int) -> tuple[float, str, int, str]:
    """(qty, unit, unit price, formula tail) of tile bought for *need_m2* (waste included).

    A tile whose product states the m² one box holds (``pack_qty`` with ``pack_unit`` "m2",
    set in the admin's material form) is bought in whole boxes, rounded up (review #22,
    2026-12-20): a box-priced tile (unit dona/komplekt/...) as N quti at the box price, an
    m²-priced one as the boxes' m² at its m² price. Without a box size the m² stay as they
    were — no tile in the catalog states one yet, so nothing changes until a shop does."""
    pack = _pack_of(material, "m2")
    if not pack:
        return need_m2, "m²", price_per_m2, ""
    boxes = max(1, math.ceil(need_m2 / pack - 1e-9))
    covered = _round2(boxes * pack)
    tail = f" ÷ {pack:g} m²/quti = {boxes} quti ({covered:.2f} m²)"
    if str(getattr(material, "unit", "")) in _SOLD_BY_PACK_UNITS:
        return boxes, "quti", int(getattr(material, "price_uzs", 0) or 0), tail
    return covered, "m²", price_per_m2, tail


def _price_per(material: "Material | None", base: str) -> int | None:
    """The shop's price for one *base* unit ("m", "m2") of *material*, however it sells it:
    per metre outright, or per pack of known length/area (price / pack size)."""
    if material is None:
        return None
    unit = str(getattr(material, "unit", ""))
    price = int(material.price_uzs)
    if unit == base:
        return price
    pack = _pack_of(material, base)
    if pack and unit in _SOLD_BY_PACK_UNITS:
        return round(price / pack)
    return None


def _shop(material: "Material | None") -> dict:
    """The line fields that say which shop product a price came from."""
    if material is None or getattr(material, "id", None) is None:
        return {}
    return {"material_id": str(material.id), **_source(material)}


def _is_kitchen(room: "Room") -> bool:
    """As _is_bathroom, for a kitchen."""
    from app.services.room_type import guess_room_type

    room_type = getattr(room, "room_type", None)
    if room_type:
        return room_type == "oshxona"
    return guess_room_type(str(getattr(room, "name", "") or "")) == "oshxona"


def _is_bathroom(room: "Room") -> bool:
    """The room's own type, or, with none set, what its name reads as (as the studio guesses it)."""
    from app.services.room_type import guess_room_type

    room_type = getattr(room, "room_type", None)
    if room_type:
        return room_type == "hammom"
    return guess_room_type(str(getattr(room, "name", "") or "")) == "hammom"


_OPENING_GAP_MM = 400


def _resolve_element_positions(elements: list[dict], wall_len_mm: float) -> list[dict]:
    """Where the studio draws each opening of a wall (frontend lib/wallPositions resolveElementPositions):
    an opening with no place of its own (``positionAuto``, or a legacy one at 0) is laid out around the
    others. Positions are the left edge in mm from the wall's start. Keep in step with the studio."""
    def auto(e: dict) -> bool:
        flag = e.get("positionAuto")
        return flag is True or (flag is None and _float(e.get("position")) <= 0)

    n = len(elements)
    if n == 0:
        return elements
    js_round = lambda v: math.floor(v + 0.5)  # noqa: E731
    width = lambda e: _float(e.get("width"))  # noqa: E731
    if n == 1:
        e = elements[0]
        return [{**e, "position": max(0, js_round((wall_len_mm - width(e)) / 2))}] if auto(e) else elements
    if n == 2:
        a = [auto(e) for e in elements]
        if not a[0] and not a[1]:
            return elements
        if a[0] != a[1]:
            fixed, free = (elements[1], elements[0]) if a[0] else (elements[0], elements[1])
            left = _float(fixed.get("position"))
            right = wall_len_mm - (left + width(fixed))
            centre = left + width(fixed) + right / 2 if right >= left else left / 2
            pos = max(0, min(wall_len_mm - width(free), js_round(centre - width(free) / 2)))
            return [{**e, "position": pos} if e is free else e for e in elements]
        start = max(0, js_round((wall_len_mm - (width(elements[0]) + _OPENING_GAP_MM + width(elements[1]))) / 2))
        return [{**elements[0], "position": start}, {**elements[1], "position": start + width(elements[0]) + _OPENING_GAP_MM}]
    return [{**e, "position": js_round(wall_len_mm / (n + 1) * (i + 1) - width(e) / 2)} if auto(e) else e
            for i, e in enumerate(elements)]


def _plumbing_geometry(room: "Room") -> dict:
    """The room's walls with lengths in metres: the room's own geometry, else the studio's saved
    one (in mm), turned into the row's form."""
    geometry = getattr(room, "geometry", None)
    if isinstance(geometry, dict) and geometry.get("walls"):
        return geometry
    state_geometry = (room.state or {}).get("geometry")
    if isinstance(state_geometry, dict) and state_geometry.get("walls"):
        def element(e: dict, length_mm: float) -> dict:
            # The studio keeps an opening's left edge in mm from the wall's start and its width in mm;
            # the row keeps the 0–1 fraction of its middle and the width in metres (lib/wallPositions).
            width = _float(e.get("width"))
            if length_mm <= 0:
                return {**e, "width": width / 1000}
            return {**e, "position": (_float(e.get("position")) + width / 2) / length_mm, "width": width / 1000}

        # An opening with no place of its own is placed first, where the studio draws it (review minor 1).
        out = {**state_geometry, "walls": [
            {**w, "length": _float(w.get("length")) / 1000,
             "elements": [element(e, _float(w.get("length"))) for e in _resolve_element_positions(
                 [e for e in w.get("elements") or [] if isinstance(e, dict)], _float(w.get("length")))]}
            for w in state_geometry["walls"] if isinstance(w, dict)
        ]}
        # The corners are in mm too: left as they were, a polygon wall read 1000 times too long.
        verts = state_geometry.get("vertices")
        if isinstance(verts, list):
            out["vertices"] = [
                [_float(v[0]) / 1000, _float(v[1]) / 1000] for v in verts if isinstance(v, (list, tuple)) and len(v) >= 2
            ]
        return out
    return {"walls": []}


def _round2(x: float) -> float:
    """To two decimals the way the studio does (JS Math.round(x * 100) / 100): a half goes up."""
    return math.floor(x * 100 + 0.5) / 100
