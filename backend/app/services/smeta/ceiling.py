"""Part D (2026-12-06): a stretch ceiling and the room's radiators; ceiling construction.

Split out of app/services/smeta.py (2026-12-20) without any change to the code."""
from __future__ import annotations

import math
from typing import TYPE_CHECKING

from app.services.smeta.catalog_prices import DEFAULT_LIGHT_TYPE
from app.services.smeta.constants import (
    APPROXIMATE_NORM_NOTE,
    DRYWALL_SHEET_M2,
    DRYWALL_SHEET_PRICE_UZS,
    DRYWALL_WASTE,
    EXTRAS_NORM_NOTE,
    FULL_DROP_CEILING_DESIGNS,
    LED_STRIP_PRICE_PER_M_UZS,
    PROFILE_PRICE_PER_M_UZS,
    RING_ONLY_CEILING_DESIGNS,
)
from app.services.smeta.models import ComputedLine
from app.services.smeta.helpers import (
    _design_state,
    _finish_work_line,
    _float,
    _make_line,
    _pack_of,
    _price_per,
    _qty_text,
    _round2,
    _shop,
    _SOLD_BY_PACK_UNITS,
)

if TYPE_CHECKING:
    from app.models.material import Material
    from app.models.norm import Norm
    from app.models.room import Room


# ---------------------------------------------------------------------------
# Part D (2026-12-06): a stretch ceiling and the room's radiators
# ---------------------------------------------------------------------------

STRETCH_CEILING_DESIGN = "stretch"
STRETCH_FINISH_LABELS: dict[str, str] = {"matte": "Natyajnoy shift (mat)", "glossy": "Natyajnoy shift (yaltiroq)"}
STRETCH_NOTE = "Taxminiy hisob — baget va kesimlar xona shakliga qarab farq qiladi, ustaga tasdiqlang."
# Lights that are not cut into the ceiling: a floor lamp stands on the floor, a sconce hangs on a wall.
_NO_CEILING_HOLE_LIGHTS: frozenset[str] = frozenset({"floor_lamp", "bra"})
RADIATOR_MAX_SECTIONS = 40


def _is_stretch_ceiling(room: "Room") -> bool:
    cfg = _design_state(room).get("ceiling")
    return isinstance(cfg, dict) and cfg.get("design") == STRETCH_CEILING_DESIGN


def _stretch_finish(room: "Room") -> str:
    """'glossy' when the user picked a glossy film, else 'matte' (the default)."""
    cfg = _design_state(room).get("ceiling") or {}
    settings = cfg.get("settings") if isinstance(cfg, dict) else None
    return "glossy" if isinstance(settings, dict) and settings.get("finish") == "glossy" else "matte"


def _ceiling_light_count(room: "Room") -> int:
    """The placed lights that hang from the ceiling, each one a ring cut into a stretch film."""
    count = 0
    for item in (room.state or {}).get("lights") or []:
        if not isinstance(item, dict) or item.get("wallId"):
            continue
        if (item.get("type") or DEFAULT_LIGHT_TYPE) in _NO_CEILING_HOLE_LIGHTS:
            continue
        count += 1
    return count


def _stretch_ceiling_lines(room: "Room", film: "Material | None" = None) -> list[ComputedLine]:
    """A stretch ceiling (part D): the film with its baguette over the ceiling's area (the floor's),
    priced by finish, its fitting by the same m², and a ring cut for each ceiling light. It is the
    ceiling's finish, so no primer, paint or board is priced with it (compute_estimate).

    *film*: the shop film the user picked in the Studio (2026-12-14), sold per m²; it prices the
    film at its own price. Only a pick does: a shop's cheapest film is no stand-in, as its colour
    and gloss are the user's choice and the norm is already per finish."""
    from app.services.norm_overrides import merged

    area = _float(room.floor_area)
    if area <= 0:
        return []
    norms = merged("finish_work")["stretch_ceiling"]
    finish = _stretch_finish(room)
    qty = _round2(area)
    shop_price = _price_per(film, "m2")
    if shop_price:
        price = shop_price
        label, shop, approximate = f"Natyajnoy shift: {film.name_uz}", _shop(film), False
    else:
        price = int(norms[f"{finish}_m2_uzs"])
        label, shop, approximate = STRETCH_FINISH_LABELS[finish], {}, True
    lines = [_make_line(
        label=label, formula=f"{_qty_text(qty)} m² × {price:,} so'm".replace(",", " "),
        qty=qty, unit="m²", price_uzs=price, category="shift", is_approximate=approximate, warning=STRETCH_NOTE,
        **shop,
    )]
    lines.append(_finish_work_line(
        "Ish: natyajnoy shift o'rnatish", area, "m²", "stretch_ceiling.work_m2_uzs", "shift",
    ))
    holes = _ceiling_light_count(room)
    if holes:
        lines.append(_finish_work_line(
            "Ish: natyajnoy shiftga chiroq teshigi", holes, "dona", "stretch_ceiling.work_light_hole_uzs", "shift",
        ))
    return [ln for ln in lines if ln is not None]


def valid_radiators(room: "Room") -> list[dict]:
    """designState.radiators that hang on a wall the room has, with a whole number of sections
    (1..RADIATOR_MAX_SECTIONS) — the studio's lib/radiator saneRadiators rule."""
    from app.services.plumbing import _room_walls

    raw = _design_state(room).get("radiators")
    if not isinstance(raw, list):
        return []
    walls = {w["id"] for w in _room_walls(getattr(room, "geometry", None))}
    out = []
    for r in raw:
        if not isinstance(r, dict) or not isinstance(r.get("id"), str) or r.get("wallId") not in walls:
            continue
        sections = r.get("sections")
        if isinstance(sections, bool) or not isinstance(sections, (int, float)) or not math.isfinite(sections):
            continue
        if int(sections) != sections or not 1 <= sections <= RADIATOR_MAX_SECTIONS:
            continue
        out.append(r)
    return out


def _picked_radiator_line(product: "Material", n: int, sections: int, per: str) -> ComputedLine | None:
    """«Radiator: <name>» for the shop radiator the user picked (2026-12-14): a sectional one (its
    ``sections`` as the piece is sold) priced per section over every section in the room, a steel
    panel per radiator. None when the product says neither (it then cannot be priced)."""
    price = int(getattr(product, "price_uzs", 0) or 0)
    sold_sections = getattr(product, "sections", None)
    if price <= 0:
        return None
    if sold_sections:
        per_section = round(price / int(sold_sections))
        return _make_line(
            label=f"Radiator: {product.name_uz}",
            formula=f"{per} seksiya × {per_section:,} so'm".replace(",", " "),
            qty=sections, unit="dona", price_uzs=per_section, category="santexnika", is_approximate=False,
            **_shop(product),
        )
    if getattr(product, "width_mm", None) and getattr(product, "height_mm", None):
        return _make_line(
            label=f"Radiator: {product.name_uz}",
            formula=f"{n} radiator × {price:,} so'm".replace(",", " "),
            qty=n, unit="dona", price_uzs=price, category="santexnika", is_approximate=False, **_shop(product),
        )
    return None


def _radiator_lines(room: "Room", product: "Material | None" = None) -> list[ComputedLine]:
    """The room's radiators (part D): their sections, one connection kit (two valves, an air valve,
    brackets and a few metres of pipe) and one fitting per radiator, from finish_work_norms.json
    "radiator" laid over with the admin's values.

    *product*: the shop radiator the user picked in the Studio (2026-12-14); it prices the radiators
    in place of the norm's sections. Only a pick does: a sectional radiator and a steel panel are
    priced on different bases, and which one is the user's choice."""
    from app.services.norm_overrides import merged

    radiators = valid_radiators(room)
    if not radiators:
        return []
    norms = merged("finish_work")["radiator"]
    n = len(radiators)
    sections = int(sum(r["sections"] for r in radiators))
    section_price, kit_price = int(norms["section_uzs"]), int(norms["kit_uzs"])
    per = " + ".join(str(int(r["sections"])) for r in radiators) + f" = {sections}" if n > 1 else str(sections)
    shop_line = _picked_radiator_line(product, n, sections, per) if product is not None else None
    lines = [
        shop_line or _make_line(
            label="Radiator seksiyasi (bimetall)",
            formula=f"{per} seksiya × {section_price:,} so'm".replace(",", " "),
            qty=sections, unit="dona", price_uzs=section_price, category="santexnika", is_approximate=True,
            warning=EXTRAS_NORM_NOTE,
        ),
        _make_line(
            label="Radiator ulash to'plami (kran, kronshteyn, quvur)",
            formula=f"{n} radiator × {kit_price:,} so'm".replace(",", " "),
            qty=n, unit="komplekt", price_uzs=kit_price, category="santexnika", is_approximate=True,
        ),
    ]
    work = _finish_work_line("Ish: radiator o'rnatish", n, "dona", "radiator.work_uzs", "santexnika")
    if work is not None:
        lines.append(work)
    return lines


def _ceiling_construction_lines(
    room: "Room",
    norms_map: "dict[str, Norm]",
    catalog: "dict[str, Material] | None" = None,
    picked: "frozenset[str] | set[str]" = frozenset(),
) -> list[ComputedLine]:
    """Suspended-ceiling construction: gips karton box + karkas profili, plus
    a hidden LED strip line when the design uses one.

    Reads ``room.state['designState']['ceiling'] = {"design":
    <CeilingDesignId>, "settings": {...}}`` — saved by the studio's "Shift"
    tab (frontend/src/lib/ceilingDesigns.ts) under the nested designState key
    (see ``_design_state``). A "non_drop" design (or no ceiling config
    recorded at all) means the structural slab is left bare: nothing built,
    nothing priced.

    This is a deliberate simplification of the frontend's exact box geometry
    (``buildCeilingParts``) down to area/perimeter formulas — full vs.
    ring-only panel area depending on the design — good enough for a
    material estimate but never exact, so every line here is flagged
    approximate — unless the user picked the product (``picked``, keys of
    ``catalog``): its price is then the shop's own, and the quantity note stays.
    """
    ceiling_cfg = _design_state(room).get("ceiling")
    if not isinstance(ceiling_cfg, dict):
        return []
    design_id = str(ceiling_cfg.get("design") or "non_drop")
    if design_id == "non_drop":
        return []

    settings: dict = ceiling_cfg.get("settings") or {}
    perimeter = _float(room.perimeter)
    floor_area = _float(room.floor_area)
    border_m = float(settings.get("border", 420)) / 1000.0
    has_strip = bool(settings.get("strip", True))

    if design_id in FULL_DROP_CEILING_DESIGNS:
        panel_area = floor_area
    elif design_id in RING_ONLY_CEILING_DESIGNS:
        panel_area = perimeter * border_m
    elif design_id == "double_layer":
        # Full first layer plus a ring-shaped second layer at the perimeter.
        panel_area = floor_area + perimeter * border_m
    else:
        # Unrecognised id (future design) — a full drop is the safer
        # over-estimate rather than silently pricing nothing.
        panel_area = floor_area

    shift_norm = norms_map.get("shift_karton")
    shift_params = shift_norm.params if shift_norm and shift_norm.params else {}
    sheet_m2 = float(shift_params.get("sheet_m2", DRYWALL_SHEET_M2))
    waste = float(shift_params.get("waste_factor", DRYWALL_WASTE))
    sheet_price = int(shift_params.get("sheet_price_uzs", DRYWALL_SHEET_PRICE_UZS))
    norm_warning_suffix = (
        f" {APPROXIMATE_NORM_NOTE}" if shift_norm is None else ""
    )

    lines: list[ComputedLine] = []
    catalog = catalog or {}

    if panel_area > 0:
        # The shop's own board: a sheet of known area at one price, or priced per m².
        board = catalog.get("gipsokarton")
        board_sheet_m2 = _pack_of(board, "m2") if str(getattr(board, "unit", "")) in _SOLD_BY_PACK_UNITS else None
        board_per_m2 = _price_per(board, "m2") if str(getattr(board, "unit", "")) == "m2" else None
        board_label, board_shop = "Shift gipsokartoni", {}
        board_exact = "gipsokarton" in picked and bool(board_sheet_m2 or board_per_m2)
        if board_sheet_m2:
            sheet_m2, sheet_price = board_sheet_m2, int(board.price_uzs)
            board_label, board_shop = f"Shift: {board.name_uz}", _shop(board)
        sheets = math.ceil(panel_area * waste / sheet_m2)
        board_qty, board_unit = sheets, "list"
        board_formula = (
            f"{panel_area:.1f} m² × {waste:.2f} (chiqindi) "
            f"÷ {sheet_m2:.1f} m²/list = {sheets} list"
        )
        if board_per_m2:
            board_qty, board_unit = round(panel_area * waste, 2), "m²"
            sheet_price = board_per_m2
            board_label, board_shop = f"Shift: {board.name_uz}", _shop(board)
            board_formula = f"{panel_area:.1f} m² × {waste:.2f} (chiqindi) = {board_qty:.2f} m²"
        lines.append(_make_line(
            label=board_label,
            formula=board_formula,
            qty=board_qty,
            unit=board_unit,
            price_uzs=sheet_price,
            category="shift",
            **board_shop,
            is_approximate=not board_exact,
            warning=(
                "Taxminiy hisob — shift konstruksiyasi murakkab shakl, "
                f"ustaga tasdiqlang.{norm_warning_suffix}"
            ),
        ))

        profile_m = math.ceil(perimeter * 2)
        profile = catalog.get("profil")
        profile_exact = "profil" in picked and bool(_price_per(profile, "m"))
        lines.append(_make_line(
            label=f"Shift profili: {profile.name_uz}" if profile_exact else "Shift profili (karkas)",
            formula=f"Perimetr {perimeter:.2f} m × 2 (yuqori/pastki karkas) = {profile_m} m",
            qty=profile_m,
            unit="m",
            price_uzs=_price_per(catalog.get("profil"), "m") or PROFILE_PRICE_PER_M_UZS,
            category="shift",
            **(_shop(catalog.get("profil")) if _price_per(catalog.get("profil"), "m") else {}),
            is_approximate=not profile_exact,
            warning="Taxminiy hisob — karkas miqdorini ustaga tasdiqlang.",
        ))
        # The frame and its boards, over the board's own area: approximate as the board line is.
        ceiling_work = _finish_work_line(
            "Ish: gipsokarton shift yig'ish", panel_area, "m²", "work_board_ceiling_m2_uzs", "shift",
            is_approximate=not board_exact,
            warning=None if board_exact else "Taxminiy hisob — karkas miqdorini ustaga tasdiqlang.",
        )
        if ceiling_work is not None:
            lines.append(ceiling_work)

    if has_strip and perimeter > 0:
        strip_m = math.ceil(perimeter)
        strip = catalog.get("led_lenta")
        strip_exact = "led_lenta" in picked and bool(_price_per(strip, "m"))
        lines.append(_make_line(
            label=f"LED lenta: {strip.name_uz}" if strip_exact else "LED lenta (shift nishi)",
            formula=f"Perimetr {perimeter:.2f} m ≈ {strip_m} m lenta",
            qty=strip_m,
            unit="m",
            price_uzs=_price_per(catalog.get("led_lenta"), "m") or LED_STRIP_PRICE_PER_M_UZS,
            category="shift",
            **(_shop(catalog.get("led_lenta")) if _price_per(catalog.get("led_lenta"), "m") else {}),
            is_approximate=not strip_exact,
            warning="Taxminiy hisob — lenta uzunligi dizayn shakliga qarab farq qiladi.",
        ))
        strip_work = _finish_work_line(
            "Ish: LED lenta o'rnatish", strip_m, "m", "electrics.work_led_strip_m_uzs", "shift",
            is_approximate=not strip_exact, file="bathroom_extras",
        )
        if strip_work is not None:
            lines.append(strip_work)

    return lines
