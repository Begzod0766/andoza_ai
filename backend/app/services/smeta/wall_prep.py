"""Wall-prep line items (suvoq → shpaklovka stages) and the wall areas a finish covers.

Split out of app/services/smeta.py (2026-12-20) without any change to the code."""
from __future__ import annotations

import math
from typing import TYPE_CHECKING

from app.services.smeta.constants import (
    APPROXIMATE_NORM_NOTE,
    PLASTER_BAG_KG,
    PLASTER_BAG_PRICE_UZS,
    PLASTER_NORM_LAYER_MM,
    PLASTER_RATE_KG_M2,
    PRIMER_BAG_KG,
    PRIMER_BAG_PRICE_UZS,
    PRIMER_RATE_KG_M2,
    PUTTY_BAG_KG,
    PUTTY_BAG_PRICE_UZS,
    PUTTY_RATE_KG_M2,
)
from app.services.smeta.models import ComputedLine
from app.services.smeta.helpers import (
    _design_state,
    _float,
    _make_line,
    _named,
    _pack_of,
    _shop,
    _SOLD_BY_PACK_UNITS,
    _to_metres,
)
from app.services.smeta.tile_areas import _is_tile, _tile_above_areas, _tile_band_m, _tiled_walls

if TYPE_CHECKING:
    from app.models.material import Material
    from app.models.norm import Norm
    from app.models.room import Room


# ---------------------------------------------------------------------------
# Wall-prep line-item computation functions (suvoq → shpaklovka stages)
# ---------------------------------------------------------------------------

def _consumption(material: "Material | None") -> float | None:
    """How much of its pack unit one m² takes, when the product says (a seller's mix, 2026-12-14);
    None: the norm's rate."""
    v = _float(getattr(material, "consumption_m2", None)) if material is not None else 0.0
    return v if v > 0 else None


def _primer_from_shop(material: "Material | None") -> tuple[float, str, int, float | None] | None:
    """(pack size, its unit "kg" or "litr", pack price, the product's own rate) of a primer sold by the
    pack: a kg one as any bag; a litre one only with its own litres per m², as the norm is per kg."""
    bag = _bag_from_shop(material)
    if bag:
        return bag[0], "kg", bag[1], _consumption(material)
    litres = _pack_of(material, "litr")
    rate = _consumption(material)
    if litres and rate and str(getattr(material, "unit", "")) in _SOLD_BY_PACK_UNITS:
        return litres, "litr", int(material.price_uzs), rate
    return None


def _bag_from_shop(material: "Material | None") -> tuple[float, int] | None:
    """(kg per bag, price per bag) of a catalog product sold by the bag, when it says how
    many kg a bag holds; None otherwise (the caller keeps the norm's defaults)."""
    kg = _pack_of(material, "kg")
    if kg and str(getattr(material, "unit", "")) in _SOLD_BY_PACK_UNITS:
        return kg, int(material.price_uzs)
    return None


def plaster_thickness_mm(room: "Room") -> float | None:
    """The plaster layer chosen in the studio's Suvoq stage (designState.plaster.thicknessMm,
    phone QA 2026-12 K11), in mm; None when none was chosen or it cannot be read."""
    plaster = _design_state(room).get("plaster")
    if not isinstance(plaster, dict):
        return None
    mm = plaster.get("thicknessMm")
    if isinstance(mm, bool) or not isinstance(mm, (int, float)) or not math.isfinite(mm) or mm <= 0:
        return None
    return float(mm)


def _plaster_line(
    room: "Room", norms_map: "dict[str, Norm]", material: "Material | None" = None,
    thickness_mm: float | None = None,
) -> ComputedLine:
    """Suvoq (wet plaster) — required only when a room starts from 'xom'. The norm's rate is
    for a 10 mm layer; a layer chosen in the studio (*thickness_mm*) scales it."""
    net_wall = _float(room.net_wall_area)
    plaster_norm = norms_map.get("suvoq")
    plaster_params = plaster_norm.params if plaster_norm and plaster_norm.params else {}
    rate = float(plaster_params.get("rate_kg_m2", PLASTER_RATE_KG_M2))
    bag_kg = int(plaster_params.get("bag_kg", PLASTER_BAG_KG))
    price = int(plaster_params.get("bag_price_uzs", PLASTER_BAG_PRICE_UZS))
    approximate = plaster_norm is None
    warning = APPROXIMATE_NORM_NOTE if plaster_norm is None else None

    label = f"Suvoq (gips) {bag_kg} kg qop"
    shop = _bag_from_shop(material)
    if shop:
        (bag_kg, price), label = shop, f"Suvoq: {_named(material.name_uz, f'{shop[0]:g} kg')}"
        # The shop's own rate (for a 10 mm layer, as the norm's), when it gives one: no longer a guess.
        if _consumption(material):
            rate, approximate, warning = _consumption(material), False, None
    if thickness_mm:
        rate = round(rate * thickness_mm / PLASTER_NORM_LAYER_MM, 2)

    kg = net_wall * rate
    bags = math.ceil(kg / bag_kg) if bag_kg > 0 else 0
    return _make_line(
        label=label,
        formula=(
            f"{net_wall:.1f} m² × {rate} kg/m² = {kg:.1f} kg → {bags} qop"
        ),
        qty=bags,
        unit="qop",
        price_uzs=price,
        category="suvoq",
        is_approximate=approximate,
        warning=warning,
        **(_shop(material) if shop else {}),
    )


def _grunt_line(
    room: "Room", norms_map: "dict[str, Norm]", material: "Material | None" = None
) -> ComputedLine:
    """Grunt (primer) — required until a room reaches 'shpaklovka'."""
    net_wall = _float(room.net_wall_area)
    grunt_norm = norms_map.get("grunt")
    grunt_params = grunt_norm.params if grunt_norm and grunt_norm.params else {}
    primer_rate = float(grunt_params.get("rate_kg_m2", PRIMER_RATE_KG_M2))
    primer_bag_kg = int(grunt_params.get("bag_kg", PRIMER_BAG_KG))
    primer_price = int(grunt_params.get("bag_price_uzs", PRIMER_BAG_PRICE_UZS))
    grunt_approximate = grunt_norm is None
    grunt_warning = APPROXIMATE_NORM_NOTE if grunt_norm is None else None

    label = f"Grunt (asosiy qatlam) {primer_bag_kg} kg qop"
    pack_unit, line_unit = "kg", "qop"
    shop = _primer_from_shop(material)
    if shop:
        primer_bag_kg, pack_unit, primer_price, own_rate = shop
        if own_rate:
            primer_rate, grunt_approximate, grunt_warning = own_rate, False, None
        label = f"Grunt: {_named(material.name_uz, f'{primer_bag_kg:g} {pack_unit}')}"
        # A can of liquid primer is a piece, not a bag.
        line_unit = "dona" if pack_unit == "litr" else "qop"

    kg_primer = math.ceil(net_wall * primer_rate)
    bags_primer = math.ceil(kg_primer / primer_bag_kg)
    return _make_line(
        label=label,
        formula=(
            f"{net_wall:.1f} m² × {primer_rate:g} {pack_unit}/m² "
            f"= {kg_primer} {pack_unit} → {bags_primer} {line_unit}"
        ),
        qty=bags_primer,
        unit=line_unit,
        price_uzs=primer_price,
        category="grunt",
        is_approximate=grunt_approximate,
        warning=grunt_warning,
        **(_shop(material) if shop else {}),
    )


def _putty_line(
    room: "Room", norms_map: "dict[str, Norm]", material: "Material | None" = None,
    tiled_m2: float = 0.0,
) -> ComputedLine | None:
    """Shpatlyovka (putty) — required until a room reaches 'shpaklovka'. Not under tile: tile is
    laid on plaster and primer, so *tiled_m2* of the walls is left out; None when nothing is left."""
    net_wall = _float(room.net_wall_area) - tiled_m2
    if net_wall < 0.05:
        return None
    putty_norm = norms_map.get("shpatlyovka")
    putty_params = putty_norm.params if putty_norm and putty_norm.params else {}
    putty_rate = float(putty_params.get("rate_kg_m2", PUTTY_RATE_KG_M2))
    putty_bag_kg = int(putty_params.get("bag_kg", PUTTY_BAG_KG))
    putty_price = int(putty_params.get("bag_price_uzs", PUTTY_BAG_PRICE_UZS))
    putty_approximate = putty_norm is None
    putty_warning = APPROXIMATE_NORM_NOTE if putty_norm is None else None

    label = f"Shpatlyovka {putty_bag_kg} kg qop"
    shop = _bag_from_shop(material)
    if shop:
        (putty_bag_kg, putty_price), label = shop, f"Shpatlyovka: {_named(material.name_uz, f'{shop[0]:g} kg')}"
        if _consumption(material):
            putty_rate, putty_approximate, putty_warning = _consumption(material), False, None

    kg_putty = net_wall * putty_rate
    bags_putty = math.ceil(kg_putty / putty_bag_kg)
    return _make_line(
        label=label,
        formula=(
            f"{net_wall:.1f} m² × {putty_rate} kg/m² "
            f"= {kg_putty:.1f} kg → {bags_putty} qop"
        ),
        qty=bags_putty,
        unit="qop",
        price_uzs=putty_price,
        category="shpatlyovka",
        is_approximate=putty_approximate,
        warning=putty_warning,
        **(_shop(material) if shop else {}),
    )


def _backsplash_over_paint(room: "Room") -> dict[str, float]:
    """Per wall, the m² of its backsplashes (tile or skinali) above its tile band, if it has one: wall
    the paint is not bought for (kitchen QA 2026-11-18 K11). Inside a tile band the tile already covers it."""
    from app.services.backsplash import backsplash_pieces, studio_walls, valid_backsplashes

    saved = valid_backsplashes(_design_state(room).get("backsplashes"))
    if not saved:
        return {}
    walls = studio_walls(room)
    ceiling_mm = _to_metres(_float(room.ceiling_h, 2.7)) * 1000
    bands = {key: _tile_band_m(covering, ceiling_mm / 1000) * 1000 for key, _, covering, _ in _tiled_walls(room)}
    out: dict[str, float] = {}
    for b in saved:
        band = bands.get(b["wallId"], 0.0)
        area = sum((x1 - x0) * max(0.0, y1 - max(y0, band)) for x0, x1, y0, y1 in backsplash_pieces(b, walls, ceiling_mm)) / 1e6
        if area > 0:
            out[b["wallId"]] = out.get(b["wallId"], 0.0) + area
    return out


def _painted_wall_areas(
    room: "Room",
    wall_surfaces_map: dict[str, str],
    materials_map: dict[str, "Material"],
) -> list[tuple[str | None, float, list[str]]]:
    """Group painted walls' net area (m²) by the material actually assigned
    to each wall — a room with two different paint colours on different
    walls must price each colour's walls against its own price, not bill
    every painted wall at whichever material a single arbitrary lookup
    happened to find first.

    Mirrors the per-wall geometry walk in ``_wallpaper_lines`` so a mixed
    paint/oboy room never double-counts a wallpapered wall's area into the
    paint line too (that wall already gets its own roll line).

    A wall counts as painted when its ``wallCoverings`` entry (own key,
    falling back to ``"ALL"``) has ``kind == "paint"`` — the frontend's
    ``WallCovering`` variant, not to be confused with the "boyoq"
    ``Material.category``. When no covering was ever recorded for a wall at
    all, fall back to whichever material category ``surfaces`` assigns it.

    Returns one ``(material_id, area_m2, wall_ids)`` tuple per distinct
    material id found among painted walls — ``material_id`` is ``None``
    when a room has no geometry at all (the caller falls back to
    ``room.net_wall_area`` and whichever boyoq material it already found).
    """
    geometry: dict = room.geometry or {}
    walls_data = geometry.get("walls", [])
    if not walls_data:
        return [(None, _float(room.net_wall_area), [])]

    ceiling_h_m = _to_metres(_float(room.ceiling_h, 2.7))
    wall_coverings: dict = _design_state(room).get("wallCoverings", {})

    # material_id -> [area_m2, wall_ids] — a plain dict preserves insertion
    # order (first-seen material first), which keeps output deterministic.
    groups: dict[str | None, list] = {}
    # The wall a backsplash covers is not painted (K11).
    splash = _backsplash_over_paint(room)
    for wall in walls_data:
        wall_key = str(wall.get("id", ""))
        covering = wall_coverings.get(wall_key) or wall_coverings.get("ALL")
        if isinstance(covering, dict) and covering.get("kind"):
            is_painted = covering.get("kind") == "paint"
        else:
            mat_id = wall_surfaces_map.get(wall_key) or wall_surfaces_map.get("ALL")
            material = materials_map.get(mat_id) if mat_id else None
            is_painted = bool(material and material.category == "boyoq")
        if not is_painted:
            continue

        raw_length = float(wall.get("length", 0) or 0)
        wall_length_m = _to_metres(raw_length)
        if wall_length_m <= 0:
            continue
        gross_area = wall_length_m * ceiling_h_m
        elements = wall.get("elements", []) or []
        openings_area = sum(
            _to_metres(float(el.get("width", 0) or 0))
            * _to_metres(float(el.get("height", 0) or 0))
            for el in elements
        )
        net_area = max(0.0, gross_area - openings_area - splash.get(wall_key, 0.0))

        mat_id = wall_surfaces_map.get(wall_key) or wall_surfaces_map.get("ALL")
        group = groups.setdefault(mat_id, [0.0, []])
        group[0] += net_area
        group[1].append(wall_key)

    # A wall tiled to a height is painted above it (spec 2026-11-10): that part joins the wall's
    # own paint product when it has one, else the paint nobody picked a product for.
    for wall_key, area in _tile_above_areas(room):
        area = max(0.0, area - splash.get(wall_key, 0.0))
        mat_id = wall_surfaces_map.get(wall_key) or wall_surfaces_map.get("ALL")
        material = materials_map.get(mat_id) if mat_id else None
        key = mat_id if material is not None and material.category == "boyoq" else None
        group = groups.setdefault(key, [0.0, []])
        group[0] += area
        group[1].append(wall_key)

    return [(mat_id, area, wall_ids) for mat_id, (area, wall_ids) in groups.items()]


def _texture_wall_areas(room: "Room") -> list[tuple[str, float, list[str]]]:
    """Group "texture" (user-uploaded custom wallpaper photo) walls' net
    area (m²) by image URL — mirrors ``_painted_wall_areas``'s geometry walk,
    but a texture wall is identified purely by its own ``url`` (there is no
    Material row behind it the way ``surfaces`` provides for paint).

    Openings ARE subtracted (unlike the oboy roll math): a custom photo
    print is sized and printed to the exact net wall area it covers, not
    hung in fixed-width strips past a door/window opening.

    Returns one ``(url, area_m2, wall_ids)`` tuple per distinct image found
    among texture-covered walls.
    """
    geometry: dict = room.geometry or {}
    walls_data = geometry.get("walls", [])
    if not walls_data:
        return []

    ceiling_h_m = _to_metres(_float(room.ceiling_h, 2.7))
    wall_coverings: dict = _design_state(room).get("wallCoverings", {})

    groups: dict[str, list] = {}
    for wall in walls_data:
        wall_key = str(wall.get("id", ""))
        covering = wall_coverings.get(wall_key) or wall_coverings.get("ALL")
        if not isinstance(covering, dict) or covering.get("kind") != "texture" or _is_tile(covering):
            continue
        url = covering.get("url")
        if not url:
            continue

        raw_length = float(wall.get("length", 0) or 0)
        wall_length_m = _to_metres(raw_length)
        if wall_length_m <= 0:
            continue
        gross_area = wall_length_m * ceiling_h_m
        elements = wall.get("elements", []) or []
        openings_area = sum(
            _to_metres(float(el.get("width", 0) or 0))
            * _to_metres(float(el.get("height", 0) or 0))
            for el in elements
        )
        net_area = max(0.0, gross_area - openings_area)

        group = groups.setdefault(url, [0.0, []])
        group[0] += net_area
        group[1].append(wall_key)

    return [(url, area, wall_ids) for url, (area, wall_ids) in groups.items()]


def _wallpaper_wall_m2(room: "Room") -> float:
    """The net area (openings out) of the walls hung with wallpaper: an "oboy" covering, or a
    "texture" that is not tile (a shop's roll or the user's own print). What the paperhanger is
    paid for (2026-12-05); the rolls themselves are counted by strip in ``_wallpaper_lines``."""
    geometry: dict = room.geometry or {}
    ceiling_h_m = _to_metres(_float(room.ceiling_h, 2.7))
    wall_coverings: dict = _design_state(room).get("wallCoverings", {})
    total = 0.0
    for wall in geometry.get("walls", []) or []:
        covering = wall_coverings.get(str(wall.get("id", ""))) or wall_coverings.get("ALL")
        if not isinstance(covering, dict) or covering.get("kind") != "oboy":
            continue
        wall_length_m = _to_metres(float(wall.get("length", 0) or 0))
        if wall_length_m <= 0:
            continue
        openings = sum(
            _to_metres(float(el.get("width", 0) or 0)) * _to_metres(float(el.get("height", 0) or 0))
            for el in wall.get("elements", []) or []
        )
        total += max(0.0, wall_length_m * ceiling_h_m - openings)
    return total + sum(area for _, area, _ in _texture_wall_areas(room))
