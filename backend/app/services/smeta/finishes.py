"""Wallpaper, texture, paint, laminate and skirting lines.

Split out of app/services/smeta.py (2026-12-20) without any change to the code."""
from __future__ import annotations

import math
import re
from typing import TYPE_CHECKING

from app.services.smeta.constants import (
    APPROXIMATE_NORM_NOTE,
    FINISH_STAND_IN_NOTE,
    LAMINAT_WASTE_DEFAULT,
    PACK_M2,
    _PER_PACK_UNITS,
    PLINTH_PIECE_M,
    PLINTH_PIECE_PRICE_UZS,
    ROLL_LENGTH_M,
    ROLL_WIDTH_M,
    WASTE_FACTORS,
)
from app.services.smeta.models import ComputedLine
from app.services.smeta.helpers import (
    _design_state,
    _door_widths_m,
    _finish_work_line,
    _float,
    _floor_covering_area_m2,
    _is_bathroom,
    _make_line,
    _named,
    _pack_of,
    _round2,
    _shop,
    _SOLD_BY_PACK_UNITS,
    _source,
    _to_metres,
)
from app.services.smeta.tile_areas import _is_tile
from app.services.smeta.tiles import WallpaperRoll

if TYPE_CHECKING:
    from app.models.material import Material
    from app.models.norm import Norm
    from app.models.room import Room


def wallpaper_catalog_key(storage_key: str) -> str:
    """The ``catalog`` key of a shop wallpaper whose Wallpaper.storage_key is *storage_key*
    (a bare key under local storage, the object's URL under S3)."""
    return f"wallpaper:{storage_key}"


def _shop_wallpaper(catalog: "dict | None", url: str) -> "WallpaperRoll | None":
    """The shop wallpaper a texture covering's image URL is, if any. Under S3 the URL is the
    stored key itself; under local storage it is ``<origin><MEDIA_URL_PREFIX>/<key>``."""
    if not catalog or not url:
        return None
    # A flattened picture is handed out as …?v=<rev> (app.services.wallpaper_photo.served_url).
    url = url.split("?", 1)[0]
    found = catalog.get(wallpaper_catalog_key(url))
    if found is None:
        from app.config import settings

        marker = settings.MEDIA_URL_PREFIX.rstrip("/") + "/"
        if marker in url:
            found = catalog.get(wallpaper_catalog_key(url.split(marker, 1)[1]))
    return found if isinstance(found, WallpaperRoll) else None


def _shop_wallpaper_lines(room: "Room", catalog: "dict | None") -> tuple[list[ComputedLine], set[str]]:
    """Per-wall roll lines for texture walls showing a shop wallpaper, and the URLs priced.

    Same strip-based purchasing as ``_wallpaper_lines``: full-height strips per wall, how
    many a roll of this product's own length yields, and so how many rolls."""
    lines: list[ComputedLine] = []
    priced: set[str] = set()
    geometry: dict = room.geometry or {}
    ceiling_h_m = _to_metres(_float(room.ceiling_h, 2.7))
    wall_coverings: dict = _design_state(room).get("wallCoverings", {})
    for wall in geometry.get("walls", []) or []:
        wall_key = str(wall.get("id", ""))
        covering = wall_coverings.get(wall_key) or wall_coverings.get("ALL")
        if not isinstance(covering, dict) or covering.get("kind") != "texture" or _is_tile(covering):
            continue
        url = covering.get("url") or ""
        roll = _shop_wallpaper(catalog, url)
        if roll is None:
            continue
        wall_length_m = _to_metres(float(wall.get("length", 0) or 0))
        if wall_length_m <= 0 or ceiling_h_m <= 0:
            continue
        priced.add(url)
        waste_factor = WASTE_FACTORS.get("", 1.10)
        roll_width = float(roll.roll_width_cm) / 100.0
        roll_length = float(roll.roll_length_m)
        strips_needed = math.ceil(wall_length_m * waste_factor / roll_width)
        strips_per_roll = max(1, math.floor(roll_length / ceiling_h_m))
        rolls = math.ceil(strips_needed / strips_per_roll)
        lines.append(_make_line(
            label=f"Oboy devor {wall_key}: {roll.name}",
            formula=(
                f"Devor {wall_key}: {wall_length_m:.2f} m × {waste_factor:.2f} (isrof) "
                f"÷ {roll_width:.2f} m = {strips_needed} polosa; "
                f"1 rulon ({roll_length:g} m) = {strips_per_roll} polosa → {rolls} rulon"
            ),
            qty=rolls,
            unit="rulon",
            price_uzs=int(roll.price_uzs),
            category="oboy",
            store_name=roll.store_name,
            store_id=roll.store_id,
            image_url=roll.image_url,
        ))
    return lines, priced


def _texture_line(url: str, area_m2: float, wall_ids: list[str]) -> ComputedLine:
    """Placeholder line for a custom photo wallpaper — compute_estimate has
    no deterministic price for this (it isn't a do'kon catalog Material at
    all), so this always comes back needing an AI price: 0 now, flagged
    approximate, with enough context in ai_price_context for the router's
    async post-pass (app.services.smeta_ai) to ask for a realistic one.
    """
    wall_note = f" (devor {', '.join(wall_ids)})" if wall_ids else ""
    return _make_line(
        label="Devor foto-bosma (individual)",
        formula=f"{area_m2:.1f} m²{wall_note} — o'lchamiga qarab chop etiladi",
        qty=round(area_m2, 2),
        unit="m²",
        price_uzs=0,
        category="texture",
        is_approximate=True,
        warning="Narx aniqlanmoqda — AI orqali taxminiy narx so'ralmoqda.",
        needs_ai_price=True,
        ai_price_context=(
            f"Xona devoriga individual buyurtma bilan chop etilgan foto-oboy "
            f"(mualliflik surati/dizayni), o'rnatish bilan birga, {area_m2:.1f} m² maydon uchun"
        ),
    )


# "2,5 л", "0,75 LT", "10L": the can a paint is sold in, as its name gives it.
_PAINT_CAN = re.compile(r"(?<![\d.,])(\d+(?:[.,]\d+)?)\s*(?:л|l|lt|litr|литр)(?![^\W\d_])", re.I)


def _paint_can_l(material: object) -> float | None:
    """The litres in one can of *material*: its pack, else what its name says; None if neither."""
    pack = _pack_of(material, "litr")  # type: ignore[arg-type]
    if pack:
        return pack
    m = _PAINT_CAN.search(str(getattr(material, "name_uz", "") or ""))
    can = float(m[1].replace(",", ".")) if m else 0.0
    return can if can > 0 else None


def _paint_litres(material: object, need_l: float) -> tuple[float, str]:
    """The litres of paint to buy for *need_l* and the working after "=": whole cans of the size
    the product is sold in (2026-11-18), else whole litres."""
    can = _paint_can_l(material)
    if can is None:
        liters = math.ceil(need_l - 1e-9)
        return liters, f"{liters} litr"
    cans = max(1, math.ceil(need_l / can - 1e-9))
    liters = _round2(cans * can)
    return liters, f"{need_l:.1f} litr → {cans} banka ({can:g} litr) = {liters:g} litr"


def paint_can(material: object) -> tuple[float, str] | None:
    """(what one can holds, "litr" | "kg") for a paint priced by the can (a shop's own paint,
    2026-12-14: unit dona, pack_qty + pack_unit); None for a paint priced by the litre. A kg can
    needs its own coverage, as the paint norm is per litre."""
    if str(getattr(material, "unit", "")) not in _SOLD_BY_PACK_UNITS:
        return None
    measure = getattr(material, "pack_unit", None)
    pack = _float(getattr(material, "pack_qty", None))
    if pack <= 0 or measure not in ("litr", "kg"):
        return None
    if measure == "kg" and _float(getattr(material, "coverage_m2", None)) <= 0:
        return None
    return pack, measure


class _PaintMaterialLike:
    """Duck-typed stand-in for Material when a painted wall resolves to no
    real boyoq row anywhere — not even a same-room fallback. Lets
    ``_paint_only_line`` still emit a normal-looking line (flagged
    approximate) instead of the caller needing a whole separate code path."""

    def __init__(self, name_uz: str, price_uzs: int) -> None:
        self.name_uz = name_uz
        self.price_uzs = price_uzs
        self.id = None
        self.store = None


def _paint_only_line(
    material: "Material",
    norm: "Norm | None",
    net_wall_m2: float,
    wall_ids: list[str],
    *,
    is_approximate: bool = False,
    warning: str | None = None,
    label_head: str = "Bo'yoq",
    category: str = "boyoq",
) -> ComputedLine:
    """Bo'yoq (paint) finish coat only — always required regardless of stage.

    ``net_wall_m2`` must cover ONLY the walls whose finish resolves to paint
    (see ``_painted_wall_area_m2``) — using the whole room's net_wall_area
    here would double-count any wall that is actually wallpapered.

    ``norm`` may be ``None`` (no matching Norm row in the database) — falls
    back to the same hardcoded defaults ``_plaster_line``/``_grunt_line``/
    ``_putty_line`` already use rather than requiring the caller to skip the
    whole line, which used to mean a room priced with an empty norms table
    got no paint line at all despite every prep line still pricing fine.
    """
    coverage = _float(norm.coverage_per_unit, 9.0) if norm else 9.0
    coats = (int(norm.coats) if norm.coats else 2) if norm else 2
    if norm is None:
        is_approximate = True
        norm_note = APPROXIMATE_NORM_NOTE
        warning = f"{warning} {norm_note}" if warning else norm_note

    wall_note = f" (devor {', '.join(wall_ids)})" if wall_ids else ""
    has_id = getattr(material, "id", None) is not None
    sold_by_can = paint_can(material)
    if sold_by_can is not None:
        # A shop's can (2026-12-14): whole cans at the can's price, worked out in what it holds.
        pack, measure = sold_by_can
        own = _float(getattr(material, "coverage_m2", None))
        coverage = own if own > 0 else coverage
        need = net_wall_m2 * coats / coverage
        cans = max(1, math.ceil(need / pack - 1e-9))
        working = (f"{net_wall_m2:.1f} m²{wall_note} × {coats} qatlam ÷ {coverage:.1f} m²/{measure}"
                   f" = {need:.1f} {measure} → {cans} banka ({pack:g} {measure})")
        qty, unit = cans, "dona"
    else:
        working = f"{net_wall_m2:.1f} m²{wall_note} × {coats} qatlam ÷ {coverage:.1f} m²/litr"
        qty, can_working = _paint_litres(material, net_wall_m2 * coats / coverage)
        working, unit = f"{working} = {can_working}", "litr"
    return _make_line(
        label=f"{label_head}: {material.name_uz}",
        formula=working,
        qty=qty,
        unit=unit,
        price_uzs=material.price_uzs,
        category=category,
        material_id=str(material.id) if has_id else None,
        **(_source(material) if has_id else {}),
        is_approximate=is_approximate,
        warning=warning,
    )


def _wallpaper_lines(
    room: "Room",
    wall_surfaces: dict[str, str],
    materials_map: dict[str, "Material"],
    norm: "Norm | None",
    norms_map: "dict[str, Norm]",
    stand_in: "Material | None" = None,
) -> list[ComputedLine]:
    """Per-wall oboy (wallpaper) lines.

    A wall with a pattern but no product of its own (the AI designer and the ready-made
    styles never pick one) is priced from ``stand_in``, the median roll in the shops,
    and flagged approximate.

    Reads wall geometry from room.geometry (lengths may be in mm; applies
    _to_metres heuristic).  Reads which walls have oboy covering from
    room.state['wallCoverings'].  Emits one ComputedLine per wall that has
    an 'oboy' kind covering.

    Purchasing is by strip, not by area: a 10.05 m roll cut into 2.7 m
    ceiling-height strips only yields 3 usable strips (≈8.1 m of the roll's
    10.05 m, not the full 10.653 m² roll area) — the leftover offcut from
    each roll can't be pieced together into a partial strip. Sizing by area
    alone systematically underestimates roll count.
    """
    geometry: dict = room.geometry or {}
    walls_data = geometry.get("walls", [])
    walls_by_id: dict[str, dict] = {str(w.get("id", "")): w for w in walls_data}

    ceiling_h_raw = _float(room.ceiling_h, 2.7)
    ceiling_h_m = _to_metres(ceiling_h_raw)

    wall_coverings: dict = _design_state(room).get("wallCoverings", {})

    lines: list[ComputedLine] = []

    # Iterate over actual wall ids from geometry — works for N-wall rooms
    wall_keys = [str(w.get("id", "")) for w in walls_data]
    for wall_key in wall_keys:
        covering = wall_coverings.get(wall_key) or wall_coverings.get("ALL")
        if not covering or not isinstance(covering, dict):
            continue
        if covering.get("kind") != "oboy":
            continue

        wall = walls_by_id.get(wall_key, {})
        raw_length = float(wall.get("length", 0) or 0)
        wall_length_m = _to_metres(raw_length)
        if wall_length_m <= 0:
            continue

        # Openings are NOT subtracted from the strip count below — a strip
        # is cut full-height and hung past a door/window opening in
        # practice (you don't piece together an interrupted strip from two
        # offcuts), so this is informational only, surfaced in the formula.
        elements = wall.get("elements", []) or []
        openings_area = sum(
            _to_metres(float(el.get("width", 0) or 0))
            * _to_metres(float(el.get("height", 0) or 0))
            for el in elements
        )

        pattern_id: str = covering.get("patternId", "") or ""
        # Waste factor: prefer DB norm (oboy_{pattern_id}), fallback to WASTE_FACTORS dict
        pattern_norm = norms_map.get(f"oboy_{pattern_id}") if pattern_id else None
        if pattern_norm is not None:
            waste_factor = _float(pattern_norm.waste_factor, 1.10)
        else:
            waste_factor = WASTE_FACTORS.get(pattern_id, 1.10)

        mat_id = wall_surfaces.get(wall_key) or wall_surfaces.get("ALL")
        material = materials_map.get(mat_id) if mat_id else None
        standing_in = material is None and stand_in is not None
        if standing_in:
            material = stand_in

        # Roll dimensions: prefer the selected product's OWN real roll size
        # (Material.roll_width_cm/roll_length_m) when set — pricing every
        # oboy product against one hardcoded generic roll regardless of which
        # real product was picked skews the count for anything not actually
        # 1.06 x 10.05 m (many real rolls are a narrower single-width size).
        # Falls back to the DB norm params for "oboy", then the constants.
        oboy_norm = norm  # passed as norm parameter
        oboy_params = getattr(oboy_norm, "params", None) or {}
        material_roll_width_cm = getattr(material, "roll_width_cm", None) if material else None
        material_roll_length_m = getattr(material, "roll_length_m", None) if material else None
        if material_roll_width_cm and material_roll_length_m:
            roll_width = float(material_roll_width_cm) / 100.0
            roll_length = float(material_roll_length_m)
        else:
            roll_width = float(oboy_params.get("roll_width_m", ROLL_WIDTH_M))
            roll_length = float(oboy_params.get("roll_length_m", ROLL_LENGTH_M))

        # Strip-based purchasing: how many full-height strips this wall
        # needs, how many strips a single roll actually yields (a roll's
        # leftover offcut below one ceiling-height is unusable), and how
        # many rolls that requires.
        strips_needed = math.ceil(wall_length_m * waste_factor / roll_width) if roll_width > 0 else 0
        strips_per_roll = max(1, math.floor(roll_length / ceiling_h_m)) if ceiling_h_m > 0 else 1
        rolls_per_wall = math.ceil(strips_needed / strips_per_roll) if strips_per_roll > 0 else 0

        label = (
            f"Oboy devor {wall_key}: {material.name_uz}"
            if material
            else f"Oboy devor {wall_key}"
        )
        openings_note = (
            f" (teshiklar {openings_area:.2f} m² polosaga ta'sir qilmaydi)"
            if openings_area > 0 else ""
        )
        formula = (
            f"Devor {wall_key}: {wall_length_m:.2f} m × {waste_factor:.2f} (isrof) "
            f"÷ {roll_width:.2f} m = {strips_needed} polosa; "
            f"1 rulon = {strips_per_roll} polosa → {rolls_per_wall} rulon"
            f"{openings_note}"
        )

        price_uzs = int(material.price_uzs) if material else 0
        # A wall's covering can reference a material id that no longer
        # resolves (deleted, or never a real row) — that must not become a
        # silent 0-price line counted as "exact": it would quietly deflate
        # the total instead of surfacing that this wall needs a material.
        material_missing = material is None

        lines.append(_make_line(
            label=label,
            formula=formula,
            qty=rolls_per_wall,
            unit="rulon",
            price_uzs=price_uzs,
            category="oboy",
            material_id=str(material.id) if material else None,
            **(_source(material) if material else {}),
            is_approximate=material_missing or standing_in,
            warning=(
                "Material topilmadi — narx smetaga kirmadi. "
                "Devor uchun material tanlang."
            ) if material_missing else (FINISH_STAND_IN_NOTE if standing_in else None),
        ))

    return lines


def _laminate_lines(
    room: "Room",
    material: "Material",
    norm: "Norm | None",
    norms_map: "dict[str, Norm]",
    plinth_material: "Material | None" = None,
) -> list[ComputedLine]:
    """Laminat qoplamasi + plinth."""
    lines: list[ComputedLine] = []
    floor_area = _floor_covering_area_m2(room)
    waste = _float(norm.waste_factor, LAMINAT_WASTE_DEFAULT) if norm else LAMINAT_WASTE_DEFAULT
    pack_m2 = _float(norm.coverage_per_unit, PACK_M2) if norm else PACK_M2

    packs = math.ceil(floor_area * waste / pack_m2)
    area_with_waste = floor_area * waste
    formula = (
        f"{floor_area:.2f} m² × {waste:.2f} (chiqindi) "
        f"= {area_with_waste:.2f} m² "
        f"÷ {pack_m2:.2f} m²/quti = {packs} quti"
    )

    # A shop prices laminate per m² (every laminat row in the catalog is unit "m2"), but it is
    # sold in whole boxes. Multiplying the box count by a per-m² price understated the floor by
    # a factor of pack_m2 (~2x), so price the boxes' m² instead. Only a material the shop prices
    # per box ("dona"/"komplekt") is multiplied by the box count.
    if getattr(material, "unit", None) in _PER_PACK_UNITS:
        qty, unit = packs, "quti"
    else:
        qty, unit = round(packs * pack_m2, 2), "m²"
        formula += f" = {qty:.2f} m²"

    kind = "Parket" if getattr(material, "category", None) == "parket" else "Laminat"
    lines.append(_make_line(
        label=f"{kind}: {material.name_uz}",
        formula=formula,
        qty=qty,
        unit=unit,
        price_uzs=material.price_uzs,
        category="laminat",
        material_id=str(material.id),
        **_source(material),
    ))

    work = _finish_work_line(
        f"Ish: {kind.lower()} yotqizish", floor_area, "m²", "work_board_floor_m2_uzs", "laminat",
    )
    if work is not None:
        lines.append(work)
    lines.extend(_skirting_lines(room, norms_map, plinth_material, tile_floor=False))

    return lines


def _skirting_lines(
    room: "Room", norms_map: "dict[str, Norm]", material: "Material | None", *, tile_floor: bool,
) -> list[ComputedLine]:
    """The floor's skirting board, when the room has one (2026-11-18): designState.skirting null
    is one the user took off, an object one they put on; never touched, every room has the
    studio's default board except a bathroom with a tile floor, which is tiled to the floor."""
    ds = _design_state(room)
    if "skirting" in ds and ds["skirting"] is None:
        return []
    if not isinstance(ds.get("skirting"), dict) and tile_floor and _is_bathroom(room):
        return []
    plinth_m = max(0.0, _float(room.perimeter) - _door_widths_m(room))
    work = _finish_work_line("Ish: plintus o'rnatish", plinth_m, "m", "work_skirting_m_uzs", "plintus")
    return [_plinth_line(room, norms_map, material), *([work] if work else [])]


def _plinth_line(
    room: "Room", norms_map: "dict[str, Norm]", material: "Material | None" = None
) -> ComputedLine:
    """Plintus (skirting board) — floor perimeter minus door widths.

    Shared by every floor covering that needs a skirting board: laminate
    always got one; tile used to get none at all, as if a tiled room's
    walls never meet a floor.
    """
    plintus_norm = norms_map.get("plintus")
    plintus_params = plintus_norm.params if plintus_norm and plintus_norm.params else {}
    plinth_piece_m = float(plintus_params.get("piece_m", PLINTH_PIECE_M))
    plinth_price = int(plintus_params.get("piece_price_uzs", PLINTH_PIECE_PRICE_UZS))
    plinth_approximate = plintus_norm is None
    plinth_warning = APPROXIMATE_NORM_NOTE if plintus_norm is None else None

    door_m = _door_widths_m(room)
    perimeter = _float(room.perimeter)
    plinth_m = max(0.0, perimeter - door_m)
    working = (
        f"Perimetr {perimeter:.2f} m − eshiklar {door_m:.2f} m "
        f"= {plinth_m:.2f} m"
    )

    # The shop's own plinth: sold by the metre, or in strips of a known length.
    if material is not None and str(getattr(material, "unit", "")) == "m":
        metres = math.ceil(plinth_m)
        return _make_line(
            label=f"Plintus: {material.name_uz}", formula=f"{working} → {metres} m",
            qty=metres, unit="m", price_uzs=int(material.price_uzs), category="plintus",
            is_approximate=False, **_shop(material),
        )
    strip_m = _pack_of(material, "m")
    if strip_m and str(getattr(material, "unit", "")) in _SOLD_BY_PACK_UNITS:
        pieces = math.ceil(plinth_m / strip_m)
        return _make_line(
            label=f"Plintus: {_named(material.name_uz, f'{strip_m:g} m')}",
            formula=f"{working} → {pieces} dona",
            qty=pieces, unit="dona", price_uzs=int(material.price_uzs), category="plintus",
            is_approximate=False, **_shop(material),
        )

    pieces = math.ceil(plinth_m / plinth_piece_m)
    return _make_line(
        label=f"Plintus ({plinth_piece_m:.1f} m dona)",
        formula=f"{working} → {pieces} dona",
        qty=pieces,
        unit="dona",
        price_uzs=plinth_price,
        category="plintus",
        is_approximate=plinth_approximate,
        warning=plinth_warning,
    )
