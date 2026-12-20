"""Pure deterministic smeta (estimate) calculation engine.

All monetary arithmetic is done in tiyin (UZS × 100) to avoid floating-point
rounding errors.  The public surface is a single function:

    compute_estimate(room, materials_map, norms_map) -> ComputedEstimate

No database access, no I/O — call it from within a router after loading the
required ORM objects.

Delta mechanic
---------------
``compute_estimate`` accepts optional ``current_state`` / ``floor_state`` /
``ceiling_state`` parameters (construction-progress stage, see
``STAGE_ORDER`` below). Every caller is expected to pass the room's real
``RoomState`` (routers load it and default to "xom" when the room has none
yet — see ``app.routers.estimate`` and ``app.routers.room_state``).  When
omitted (``None``), ``stage_index()`` treats it as "xom" (raw shell) — the
safest default, since it includes every prep line rather than silently
skipping one.

Prep lines whose stage is already behind the room's current progress are
skipped — this is the core of the "delta" mechanic implemented in
``app.services.delta``.  The paint/wallpaper finish line itself is never
skipped: choosing a finish is the whole point of the tool, independent of
how far the room's substrate prep has progressed.
"""
from __future__ import annotations

import math
import re
import uuid
from dataclasses import dataclass, field
from typing import TYPE_CHECKING

from app.services.owned_items import explicit_finish_picked, is_owned, owned_status, scan_reviewed

if TYPE_CHECKING:
    from app.models.material import Material
    from app.models.norm import Norm
    from app.models.room import Room

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

ROLL_WIDTH_M: float = 1.06        # wallpaper roll width
ROLL_LENGTH_M: float = 10.05      # wallpaper roll length
ROLL_AREA_M2: float = ROLL_WIDTH_M * ROLL_LENGTH_M  # 10.653 m² per roll
PACK_M2: float = 2.13             # laminate pack coverage (from norm; overridable)
PLINTH_PIECE_M: float = 2.5       # standard plinth strip length
DOOR_WIDTH_DEFAULT_M: float = 0.9  # door width assumed when no geometry data

PLASTER_RATE_KG_M2: float = 8.5      # kg of gypsum plaster per m² (~10mm layer)
PLASTER_NORM_LAYER_MM: float = 10.0  # the layer PLASTER_RATE_KG_M2 (and the norm's rate) is for
PLASTER_BAG_KG: int = 30
PLASTER_BAG_PRICE_UZS: int = 65_000     # hardcoded Tashkent 2024 avg

PRIMER_RATE_KG_M2: float = 0.15   # kg of primer per m²
PRIMER_BAG_KG: int = 5
PRIMER_BAG_PRICE_UZS: int = 45_000   # hardcoded Tashkent 2024 avg

PUTTY_RATE_KG_M2: float = 1.2     # kg of putty per m²
PUTTY_BAG_KG: int = 25
PUTTY_BAG_PRICE_UZS: int = 85_000    # hardcoded Tashkent 2024 avg

PLINTH_PIECE_PRICE_UZS: int = 35_000  # per 2.5 m plinth strip
GALTEL_PIECE_M: float = 2.0        # standard ceiling cornice (galtel) strip length
# Per 2 m polystyrene/polyurethane cornice strip: the median of the market prices seen on
# 2026-10-19 (wert.uz TERMOTECH PENOPLAST LUX 5 460-17 160 so'm, its 80x80 model 7 800 so'm per 2 m;
# prom.uz De-Baget (TEPLODOM) 7 500-24 000 so'm, its 50x50 model 7 500 so'm per 2 m;
# stroyka.uz 8 000-13 500 so'm). The so'm-priced listings across the three, sorted, have
# a median of 10 920 so'm, rounded to 11 000.
GALTEL_PIECE_PRICE_UZS: int = 11_000

ELEC_AVG_RUN_M: float = 8.0
ELEC_SLACK: float = 1.15
ELEC_CABLE_PRICE_UZS: int = 10_000   # UZS per cable-metre estimate

TILE_WASTE: float = 1.10
LAMINAT_WASTE_DEFAULT: float = 1.07
# Material.unit values meaning "the price is for one whole box/set" rather than per m².
_PER_PACK_UNITS: frozenset[str] = frozenset({"dona", "komplekt"})

# A painted wall whose covering never resolved to a real boyoq Material at
# all (no material anywhere in materials_map, not even a same-room fallback)
# still needs paint bought — same reasoning as FURNITURE_FALLBACK_PRICE_UZS:
# a 0-priced line silently understates the room, a flagged-approximate
# nonzero one at least gives a realistic ballpark.
PAINT_FALLBACK_PRICE_PER_LITER_UZS: int = 28_000  # hardcoded Tashkent 2024 avg

# Suspended-ceiling construction ("Shift" tab — frontend/src/lib/ceilingDesigns.ts).
# Approximates the frontend's exact box geometry (buildCeilingParts) with
# simple area/perimeter formulas — good enough for a material estimate, so
# every line here is always flagged approximate.
DRYWALL_SHEET_M2: float = 3.0          # standard 1.2 × 2.5 m gips karton list
DRYWALL_WASTE: float = 1.15
DRYWALL_SHEET_PRICE_UZS: int = 95_000     # hardcoded Tashkent 2024 avg
PROFILE_PRICE_PER_M_UZS: int = 10_000     # UD/CD karkas profili + metizlar, metrga
LED_STRIP_PRICE_PER_M_UZS: int = 45_000   # alyuminiy profil + LED lenta + drayver ulushi
# Designs whose main panel drops across the whole ceiling vs. only a
# perimeter ring — see CEILING_DESIGNS in ceilingDesigns.ts for the geometry
# each of these actually builds.
FULL_DROP_CEILING_DESIGNS: frozenset[str] = frozenset({"flat", "floating"})
RING_ONLY_CEILING_DESIGNS: frozenset[str] = frozenset({"border", "recessed"})

# Shown on any estimate line whose material norm (per-unit usage rate) wasn't
# found for the given surface/params — the line still gets priced, using a
# sensible default, but the number is an approximation rather than a real
# per-project norm lookup. One shared string instead of six near-identical
# inline literals, worded as a customer-facing sentence rather than a log
# message (SmetaPage already renders line.is_approximate as a separate
# "~taxminiy" badge — this note explains *why*, so it must add information
# instead of repeating that badge in different words).
APPROXIMATE_NORM_NOTE = (
    "Bu qism uchun aniq norma topilmadi — standart ko'rsatkich bo'yicha hisoblandi."
)

# ---------------------------------------------------------------------------
# Furniture ("equipment") pricing
#
# Placed furniture (room.state['furniture']) references items from the
# frontend's static FURNITURE_CATALOG (frontend/src/lib/furnitureCatalog.ts)
# by a string slug id, e.g. 'couch_84' — a 3D-placement catalog with no
# pricing of its own, entirely separate from the DB-backed Furniture table
# the Do'kon shop prices against (which uses UUID ids). Reconciling the two
# into one priced catalog is a real follow-up; this is the pragmatic bridge
# in the meantime — known slugs get a real reference price, anything else
# (a new catalog item, or a user's own uploaded model) falls back to a
# category-typical estimate and is flagged approximate, same pattern as the
# electrical line above.
FURNITURE_CATALOG_PRICES_UZS: dict[str, int] = {
    "boconcept_hauge_table": 8_000_000,
    "couch_84": 6_000_000,
}
FURNITURE_FALLBACK_PRICE_UZS: int = 2_000_000

# A catalog piece with no price (phone QA 2026-12-06 #2: the free CC0 / CC BY models — a pendant
# lamp, a mirror, a stove — were each 2 000 000 so'm): a typical Tashkent price for that kind of
# piece, still flagged approximate. By name first (the free models' category is often "boshqa"),
# then by infer_role; anything still unknown ("decor", infer_role's default) keeps FURNITURE_FALLBACK_PRICE_UZS.
FURNITURE_FALLBACK_BY_NAME: tuple[tuple[re.Pattern[str], int], ...] = tuple(
    (re.compile(pattern, re.I), price) for pattern, price in (
        (r"qandil|lyustra|люстр|chandelier", 900_000),
        (r"\bbra\b|(?<![а-яё])бра(?![а-яё])|sconce", 250_000),
        (r"chiroq|lampa|plafon|svetilnik|светильн|лампа|torsher|торшер|\blamp\b|pendant", 400_000),
        (r"trelyaj|трельяж|tryumo|трюмо", 1_500_000),
        (r"ko.?zgu|oyna\b|зеркал|mirror", 400_000),
        (r"vityajka|вытяжк|\bhood\b", 1_500_000),
        (r"\bplita\b|(?<![а-яё])плита(?![а-яё])|\bstove\b|duxovka|духовк|\boven\b", 3_000_000),
        (r"bufet|буфет|dresser", 2_500_000),
        (r"osma\s+shkaf|навесн\S*\s+шкаф|wall\s+cabinet", 1_200_000),
        (r"oyoq\s+kiyim|обувн|shoe", 900_000),
        (r"bolalar\s+karavot|детск\S*\s+кроват", 2_500_000),
    )
)
FURNITURE_FALLBACK_BY_ROLE: dict[str, int] = {
    "sofa": 5_000_000, "bed": 3_500_000, "wardrobe": 3_000_000, "armchair": 1_500_000,
    "dining_table": 2_000_000, "dining_chair": 400_000, "desk": 1_200_000, "desk_chair": 700_000,
    "shelf": 1_500_000, "tv_unit": 1_500_000, "nightstand": 600_000, "coffee_table": 800_000,
    "rug": 800_000,
    "sink": 900_000, "toilet": 1_500_000, "bathtub": 2_500_000, "shower": 2_500_000, "bidet": 1_200_000,
}


def furniture_fallback_price(row: object, name: str) -> int:
    """The approximate unit price of a piece no shop prices: by its name, its role, else the flat fallback.
    A piece whose category is "lampa" (a ceiling or wall lamp) is a lamp even when its name says nothing."""
    for pattern, price in FURNITURE_FALLBACK_BY_NAME:
        if pattern.search(name or ""):
            return price
    if (getattr(row, "category", None) if row is not None else None) == "lampa":
        return 400_000
    role = _furniture_role(row, name)
    return FURNITURE_FALLBACK_BY_ROLE.get(role, FURNITURE_FALLBACK_PRICE_UZS)


# On a floor, wallpaper or paint line priced from the median shop product because the
# user (or the AI designer / a ready-made style) chose the finish but not a product.
TILE_NORM_NOTE = "Narx taxminiy — do'konda bu mahsulot topilmadi, o'rtacha narx olindi."
WALL_TILE_NORM_NOTE = "Narx taxminiy — do'konda plitka topilmadi, o'rtacha narx olindi."
EXTRAS_NORM_NOTE = "Narx taxminiy — do'konda bu jihoz topilmadi, o'rtacha narx olindi."
FAN_CABLE_NOTE = "Kabel uzunligi taxminiy — ventilyator eng yaqin chiroq liniyasiga ulanadi deb olindi."
FINISH_STAND_IN_NOTE = (
    "Mahsulot tanlanmagan — do'kondagi o'rtacha narx olindi. "
    "Aniq narx uchun o'zingiz mahsulot tanlang."
)

# ---------------------------------------------------------------------------
# Light fixture pricing
#
# Placed lights (room.state['lights']) reference a fixture kind from the
# frontend's static LIGHT_TYPES (frontend/src/lib/lightCatalog.ts) by a
# `type` slug — same shape problem as furniture above (a 3D-placement
# catalog, no pricing of its own), same bridge: known slugs get a reference
# price, an unrecognized/missing one falls back to a generic fixture price
# flagged approximate. A light with no `type` at all predates fixture types
# and is a plain ceiling light (DEFAULT_LIGHT_TYPE in lightCatalog.ts).
# Previously lights only ever showed up as electrical *points* in the wiring
# estimate (_electrical_line) — the fixtures themselves were never priced,
# so a room with five chandeliers and a room with five bare sockets summed
# to the same "jihoz" total.
LIGHT_CATALOG_PRICES_UZS: dict[str, int] = {
    "pendant": 250_000,
    "chandelier": 1_500_000,
    "ceiling": 150_000,
    "downlight": 80_000,
    "spotlight": 120_000,
    "ies": 350_000,
    "led_panel": 300_000,
    "led_linear": 200_000,
    "track": 400_000,
    "led_track": 450_000,
    "bra": 180_000,
    "bath": 220_000,
    "floor_lamp": 350_000,
}
LIGHT_FALLBACK_PRICE_UZS: int = 200_000
DEFAULT_LIGHT_TYPE: str = "ceiling"

# Uzbek display names for the catalog above — mirrors LIGHT_TYPES[].name in
# lightCatalog.ts. Placed-light entries don't carry a name snapshot (unlike
# furniture's optional unitPriceUzs/name), so this is the only source.
LIGHT_TYPE_NAMES: dict[str, str] = {
    "pendant": "Osma chiroq",
    "chandelier": "Qandil",
    "ceiling": "Shift chirog'i",
    "downlight": "Downlight",
    "spotlight": "Spot chiroq",
    "ies": "IES spot",
    "led_panel": "LED panel",
    "led_linear": "LED chiziqli",
    "track": "Trek (shina)",
    "led_track": "LED trek chirog'i",
    "bra": "Bra",
    "bath": "Vanna chirog'i",
    "floor_lamp": "Torsher",
}

NON_WALL_SURFACE_KEYS: frozenset[str] = frozenset({"floor", "ceiling"})

# surfaces["smeta:<smeta_key>"]: a shop product the user picked in the studio for one of the
# estimate's own lines (the ceiling's board, profile, strip, cornice). It prices that line in
# place of the shop's cheapest product, and, the price being the user's own pick, exactly.
PICKED_PRODUCT_PREFIX = "smeta:"
# The electrical devices, cables and light fixtures (seller catalogue step 4, 2026-12-14): a pick
# prices that device's, cable's or light type's line in the room.
ELECTRICAL_PICKABLE_KEYS: frozenset[str] = frozenset(
    {"rozetka", "rozetka_2", "rozetka_media", "rozetka_kuch", "vyklyuchatel", "vyklyuchatel_2", "shchit",
     "kabel", "kabel_kuch"} | {f"light:{t}" for t in LIGHT_CATALOG_PRICES_UZS})
# The plumbing parts (seller catalogue step 5, 2026-12-14): a pick prices that part's line in the room
# (a fixture's mixer, trap or hose, the WC frame, a machine's tap, the heater, the inlet parts, the collector).
PLUMBING_PICKABLE_KEYS: frozenset[str] = frozenset(
    {"smesitel_rakovina", "smesitel_oshxona", "smesitel_vanna", "smesitel_dush", "smesitel_bide",
     "sifon_rakovina", "sifon_oshxona", "sifon_vanna", "sifon_dush", "trap_pol", "gofra_unitaz", "sifon_kir",
     "sifon_idish", "kran_kir", "kran_idish", "podvodka", "kollektor", "hisoblagich_suv", "filtr_suv", "reduktor",
     "klapan_teskari", "boyler", "installyatsiya", "sochiq_quritgich", "sochiq_quritgich_el"})
# A skirting board and a radiator (step 6, 2026-12-14): a plinth pick prices the skirting line, a
# radiator pick the room's radiators (_radiator_lines).
# The building materials (step 7, 2026-12-14): a pick prices its line wherever the estimate uses that key
# (the wall prep, the tile work, the waterproofing, the backsplash, the screed, the silicone).
BUILDING_PICKABLE_KEYS: frozenset[str] = frozenset(
    {"suvoq", "shpatlyovka", "grunt", "plitka_yelimi", "zatirka", "gidro_mastika", "gidro_lenta", "skinali",
     "styajka", "silikon"})
PICKABLE_SMETA_KEYS: frozenset[str] = frozenset({"gipsokarton", "profil", "led_lenta", "galtel", "suvoq", "natyajnoy",
                                                  "plintus", "radiator"}) | ELECTRICAL_PICKABLE_KEYS | PLUMBING_PICKABLE_KEYS \
    | BUILDING_PICKABLE_KEYS


def _is_wall_surface_key(key: str) -> bool:
    return key not in NON_WALL_SURFACE_KEYS and not key.startswith(PICKED_PRODUCT_PREFIX)


def _picked_products(surfaces: dict[str, str], materials_map: "dict[str, Material]") -> "dict[str, Material]":
    """{smeta_key: the product the user picked for it}. A pick whose product is gone, or is
    a product for another line, is ignored: the line keeps its usual price."""
    picked: dict = {}
    for key, mid in surfaces.items():
        if not key.startswith(PICKED_PRODUCT_PREFIX) or not mid:
            continue
        smeta_key = key[len(PICKED_PRODUCT_PREFIX):]
        material = materials_map.get(str(mid))
        if smeta_key in PICKABLE_SMETA_KEYS and material is not None and getattr(material, "smeta_key", None) == smeta_key:
            picked[smeta_key] = material
    return picked

# Waste factors by wallpaper pattern type
WASTE_FACTORS: dict[str, float] = {
    "tekstura": 1.05,
    "yolli": 1.10,
    "damask": 1.15,
    "geometrik": 1.15,
    "gul": 1.15,
    "bolalar": 1.15,
}

# ---------------------------------------------------------------------------
# Construction-progress stages (delta mechanic)
# ---------------------------------------------------------------------------
#
# Mirrors app.models.room_state.VALID_ROOM_STATES:
#   xom        – korobka / raw shell
#   suvoq      – plastered
#   shpaklovka – primed + puttied, ready to paint
#   tayyor     – fully finished
STAGE_ORDER: tuple[str, ...] = ("xom", "suvoq", "shpaklovka", "tayyor")
STAGE_SUVOQ: str = "suvoq"
STAGE_SHPAKLOVKA: str = "shpaklovka"


def stage_index(state: str | None) -> int:
    """Return the ordinal position of *state* in STAGE_ORDER.

    Unknown or ``None`` values are treated as the earliest stage ("xom") —
    the safe default that never over-skips required work.
    """
    if state in STAGE_ORDER:
        return STAGE_ORDER.index(state)
    return 0


# ---------------------------------------------------------------------------
# Result types
# ---------------------------------------------------------------------------

@dataclass
class ComputedLine:
    """A single line item in the smeta."""
    label: str
    formula: str
    qty: float
    unit: str
    unit_price_uzs: int
    subtotal_uzs: int
    category: str = ""
    material_id: str | None = None
    store_name: str | None = None
    # The shop (Store.id) a line's price came from, and its product's photo — set wherever a
    # line is priced from a shop's Material / Furniture / Wallpaper row (see _source). Saved
    # estimates from before these existed simply lack them.
    store_id: str | None = None
    image_url: str | None = None
    is_approximate: bool = False
    warning: str | None = None
    # Set only on a line compute_estimate genuinely cannot price on its own
    # (no deterministic catalog price exists for it at all — see the
    # "texture" wall-covering line below). The router's async post-pass
    # (app.services.smeta_ai) looks for these, asks an LLM prompted as an
    # experienced builder for a realistic ballpark, and backfills
    # unit_price_uzs/subtotal_uzs when one comes back — otherwise the line
    # stays at 0 with this context intact, never blocking the estimate.
    needs_ai_price: bool = False
    ai_price_context: str | None = None
    # Set only when app.services.market_prices replaced the price with one
    # found on a real shop page: where it came from and when it was checked.
    price_source: str | None = None
    source_url: str | None = None
    price_checked_at: str | None = None
    # What the market lookup made of this line, when one ran: found / not_found /
    # service_error / limit (app.services.market_prices). None when it was not looked up.
    market_status: str | None = None


@dataclass
class ComputedEstimate:
    """Returned by compute_estimate(); not yet persisted.

    total_exact_uzs / total_approx_uzs split the line items by
    ``is_approximate`` — a fallback-priced furniture item or a prep line
    with no matching Norm row are real spend the user will actually incur,
    just priced less precisely than a line backed by a real catalog
    Material. ``total_uzs`` is their sum (the full expected spend); it used
    to silently drop the approximate portion, which understated the total
    and (via app.services.delta) could collapse delta_savings_uzs to 0
    whenever the only thing distinguishing two stages was an
    approximately-priced prep line.
    """
    lines: list[ComputedLine] = field(default_factory=list)
    total_exact_uzs: int = 0
    total_approx_uzs: int = 0
    total_uzs: int = 0
    total_min: int = 0
    total_max: int = 0
    # has_electrical says whether an electrical line exists at all (none when
    # no point is placed, since phone QA 2026-12 K11), and electrical_confirmed
    # whether one is backed by real placed points or a measured run.
    has_electrical: bool = False
    electrical_confirmed: bool = False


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


_WALL_TILE_URL_SIZE = re.compile(r"-(\d+)x(\d+)\.\w+$")


def _covering_tile_size(covering: object) -> tuple[int, int] | None:
    """The size of a wall's tile (mm, short side first), off the studio's baked tile image
    ("/wall/tile/marble-white-600x300.jpg", see frontend wallTileUrl); None when it gives none."""
    url = covering.get("url") if isinstance(covering, dict) else None
    m = _WALL_TILE_URL_SIZE.search(str(url or ""))
    if m is None:
        return None
    a, b = int(m[1]), int(m[2])
    return (min(a, b), max(a, b))


def _floor_tile_size(room: "Room") -> tuple[int, int] | None:
    """The size of a tile floor's tile (mm, short side first), from its laying pattern's plank."""
    pattern = _design_state(room).get("floorPattern")
    settings = pattern.get("settings") if isinstance(pattern, dict) else None
    if not isinstance(settings, dict):
        return None
    a, b = _float(settings.get("plankLengthCm")) * 10, _float(settings.get("plankWidthCm")) * 10
    if a <= 0 or b <= 0:
        return None
    return (int(round(min(a, b))), int(round(max(a, b))))


def _surface_key(catalog: dict, key: str, surface: str | None):
    """catalog[key + "@surface"]. A catalogue built with surface groups (any "@" tile key) never
    falls back to the plain key, which also holds tiles for the other surface: a wall-only tile
    must not price or name a floor (review 2026-12-12). A catalogue without them (an older one)
    keeps the plain key."""
    if surface is None:
        return catalog.get(key)
    if any(k.startswith("finish:plitka") and "@" in k for k in catalog):
        return catalog.get(f"{key}@{surface}")
    return catalog.get(key)


def _tile_stand_in(catalog: dict, sizes: list, surface: str | None = None) -> tuple["Material | None", bool]:
    """The shop tile a tile nobody picked a product for is priced from, and whether the line may
    name it (2026-11-18): the median shop tile of the one size chosen, when there is one, else the
    median of all the shop's tiles, which is no product the user chose and is not named."""
    from app.services.estimate_catalog import tile_size_key

    if sizes and len(set(sizes)) == 1 and sizes[0] is not None:
        shop = _surface_key(catalog, tile_size_key(sizes[0]), surface)
        if _price_per(shop, "m2"):
            return shop, True
    return _surface_key(catalog, "finish:plitka", surface), False


def _wall_tile_line(area_m2: float, wall_ids: list[str], catalog: dict, sizes: list | None = None) -> ComputedLine:
    """The wall tile to buy: the tiled area plus waste, at the shop's median tile price of the
    walls' tile size (nobody picks a tile product for a wall yet), else of every tile, else a norm
    price. Approximate either way; only a tile of the chosen size is named."""
    from app.services.tile_work import load_tile_norms

    shop, named = _tile_stand_in(catalog, sizes or [], "devor")
    shop_price = _price_per(shop, "m2")
    price = shop_price or int(load_tile_norms()["wall_tile_m2_uzs"])
    need = _round2(area_m2 * TILE_WASTE)
    qty, unit, price, boxes = _tile_boxes(need, shop if shop_price and named else None, price)
    walls = f" (devor {', '.join(wall_ids)})" if wall_ids else ""
    label = "Devor plitkasi"
    if shop_price:
        label = f"Devor plitkasi: {shop.name_uz}" if named else "Devor plitkasi (o'rtacha narx)"
    return _make_line(
        label=label,
        formula=f"{area_m2:.2f} m² × {TILE_WASTE:.2f} (chiqindi) = {need:.2f} m²{boxes}{walls}",
        qty=qty, unit=unit, price_uzs=price, category="plitka_devor",
        is_approximate=True,
        warning=FINISH_STAND_IN_NOTE if shop_price else WALL_TILE_NORM_NOTE,
        **(_shop(shop) if shop_price and named else {}),
    )


def wall_tile_product_ids(room: "Room") -> list[str]:
    """The shop tile products picked for the room's tiled walls (the covering's
    ``shopMaterialId``, set by the studio's «Do'kondan tanlang», 2026-12-13): the routers load
    these with the surfaces' products, so the estimate can price the tile the user chose."""
    out: list[str] = []
    for covering in (_design_state(room).get("wallCoverings") or {}).values():
        mid = covering.get("shopMaterialId") if _is_tile(covering) else None
        try:
            key = str(uuid.UUID(str(mid))) if mid else None
        except ValueError:
            key = None  # not an id the studio writes; the wall is priced at the median
        if key and key not in out:
            out.append(key)
    return out


def _uuid_text(raw: object) -> str | None:
    try:
        return str(uuid.UUID(str(raw))) if raw else None
    except ValueError:
        return None


def _openings(room: "Room"):
    """Every opening of the room's own geometry, as stored (borrowed ``bare`` ones included)."""
    for wall in (getattr(room, "geometry", None) or {}).get("walls", []) or []:
        for el in wall.get("elements", []) or []:
            if isinstance(el, dict):
                yield el


def opening_product_ids(room: "Room") -> list[str]:
    """The shop doors and windows picked for the room's openings (the element's
    ``shop_material_id``, set by the studio's «Do'kondan tanlang», 2026-12-14)."""
    out: list[str] = []
    for el in _openings(room):
        key = None if el.get("bare") else _uuid_text(el.get("shop_material_id"))
        if key and key not in out:
            out.append(key)
    return out


def picked_product_ids(room: "Room") -> list[str]:
    """Every shop product the user picked in the studio outside ``surfaces``: tiles for tiled
    walls and doors and windows for openings. The routers load these with the surfaces' products."""
    out = wall_tile_product_ids(room)
    return out + [k for k in opening_product_ids(room) if k not in out]


def _wall_tile_product(covering: dict, materials_map: "dict[str, Material] | None") -> "Material | None":
    """The shop tile picked for a tiled wall, when it is loaded and sold by the square metre."""
    mid = covering.get("shopMaterialId")
    material = (materials_map or {}).get(str(mid)) if mid else None
    if material is None or str(getattr(material, "category", "")) != "plitka":
        return None
    return material if _price_per(material, "m2") else None


def _wall_tile_lines(
    room: "Room", tiled: list[tuple[str, float]], catalog: dict, materials_map: "dict[str, Material] | None",
) -> list[ComputedLine]:
    """The wall tile to buy: a line per shop tile the user picked for its walls, at that product's
    own price, and the rest of the tiled walls at the shops' median (``_wall_tile_line``). Before,
    a picked tile was priced at the median too (2026-12-13)."""
    coverings = {key: covering for key, _, covering, _ in _tiled_walls(room)}
    by_product: dict[str, tuple["Material", list[tuple[str, float]]]] = {}
    rest: list[tuple[str, float]] = []
    for wall, area in tiled:
        if area <= 0:
            continue
        material = _wall_tile_product(coverings.get(wall) or {}, materials_map)
        if material is None:
            rest.append((wall, area))
        else:
            by_product.setdefault(str(material.id), (material, []))[1].append((wall, area))
    lines: list[ComputedLine] = []
    for material, walls in by_product.values():
        area_m2 = sum(a for _, a in walls)
        need = _round2(area_m2 * TILE_WASTE)
        qty, unit, price, boxes = _tile_boxes(need, material, int(_price_per(material, "m2") or 0))
        lines.append(_make_line(
            label=f"Devor plitkasi: {material.name_uz}",
            formula=f"{area_m2:.2f} m² × {TILE_WASTE:.2f} (chiqindi) = {need:.2f} m²{boxes} (devor {', '.join(w for w, _ in walls)})",
            qty=qty, unit=unit, price_uzs=price, category="plitka_devor",
            **_shop(material),
        ))
    if rest:
        lines.append(_wall_tile_line(
            sum(a for _, a in rest), [w for w, _ in rest], catalog,
            [_covering_tile_size(coverings.get(w)) for w, _ in rest],
        ))
    return lines


def _floor_tile_area_m2(room: "Room", floor_mat: "Material | None", floor_already_done: bool) -> float:
    """The floor area laid in tile now: a picked tile product, or the studio's tile floor with no
    product behind it. Nothing for a floor already finished."""
    if floor_already_done:
        return 0.0
    if floor_mat is not None:
        is_tile = str(getattr(floor_mat, "category", "")) == "plitka"
    else:
        ds = _design_state(room)
        is_tile = ds.get("floorConfigured") is True and ds.get("floorType") == "tile"
    return _floor_covering_area_m2(room) if is_tile else 0.0


def _packed_line(*, label: str, area_m2: float, kg_m2: float, norm_pack_kg: float, norm_pack_uzs: int,
                 unit: str, shop: "Material | None") -> ComputedLine:
    """A material bought in whole packs for an area: the shop's tagged product in its own pack, else
    the norm pack at the norm price, marked approximate."""
    bag = _bag_from_shop(shop)
    if bag:
        kg_m2 = _consumption(shop) or kg_m2
    kg = area_m2 * kg_m2
    pack_kg, price = bag if bag else (norm_pack_kg, norm_pack_uzs)
    packs = max(1, math.ceil(kg / pack_kg - 1e-9))
    return _make_line(
        label=f"{label}: {shop.name_uz}" if bag else label,
        formula=f"{area_m2:.2f} m² × {kg_m2:g} kg/m² = {kg:.1f} kg → {packs} {unit} ({pack_kg:g} kg)",
        qty=packs, unit=unit, price_uzs=int(price), category="plitka_ish",
        is_approximate=not bag, warning=None if bag else TILE_NORM_NOTE,
        **(_shop(shop) if bag else {}),
    )


def _tile_work_lines(floor_m2: float, wall_m2: float, catalog: dict, backsplash_m2: float = 0.0) -> list[ComputedLine]:
    """What laying tile takes besides the tile: adhesive and grout for the whole tiled area (a tile
    backsplash's too, spec 2026-11-14), and the tiler's work, the floor and the walls at their own
    rates (spec 2026-11-10); a backsplash's laying is its own line (``_backsplash_lines``)."""
    from app.services.tile_work import load_tile_norms

    area = floor_m2 + wall_m2 + backsplash_m2
    if area <= 0:
        return []
    n = load_tile_norms()
    lines = [
        _packed_line(label="Plitka yelimi", area_m2=area, kg_m2=n["adhesive_kg_m2"], norm_pack_kg=n["adhesive_bag_kg"],
                     norm_pack_uzs=n["adhesive_bag_uzs"], unit="qop", shop=catalog.get("plitka_yelimi")),
        _packed_line(label="Zatirka", area_m2=area, kg_m2=n["grout_kg_m2"], norm_pack_kg=n["grout_pack_kg"],
                     norm_pack_uzs=n["grout_pack_uzs"], unit="dona", shop=catalog.get("zatirka")),
    ]
    for label, m2, price in (
        ("Ish: pol plitkasini terish", floor_m2, n["work_floor_m2_uzs"]),
        ("Ish: devor plitkasini terish", wall_m2, n["work_wall_m2_uzs"]),
    ):
        if m2 > 0:
            qty = _round2(m2)
            lines.append(_make_line(
                label=label, formula=f"{_qty_text(qty)} m² × {int(price):,} so'm".replace(",", " "),
                qty=qty, unit="m²", price_uzs=int(price), category="plitka_ish",
            ))
    return lines


def _backsplash_lines(room: "Room", catalog: dict) -> tuple[list[ComputedLine], float, dict[str, float]]:
    """A kitchen backsplash (spec 2026-11-14), in any room that has one: the tile ones' tile (plus
    waste) and laying, the skinali ones' glass and fitting, by the square metre of what is left of
    each once the doors and windows are cut out. Also the tile backsplashes' area (for the adhesive
    and grout) and, per wall, the part of each backsplash inside that wall's tile band (not tiled twice)."""
    from app.services.backsplash import backsplash_area_m2, backsplash_pieces, studio_walls, valid_backsplashes
    from app.services.tile_work import load_tile_norms

    saved = valid_backsplashes(_design_state(room).get("backsplashes"))
    if not saved:
        return [], 0.0, {}
    walls = studio_walls(room)
    ceiling_h_m = _to_metres(_float(room.ceiling_h, 2.7))
    ceiling_mm = ceiling_h_m * 1000
    bands = {key: _tile_band_m(covering, ceiling_h_m) * 1000 for key, _, covering, _ in _tiled_walls(room)}
    by_material: dict[str, list[tuple[float, list]]] = {"tile": [], "skinali": []}
    cover: dict[str, float] = {}
    for b in saved:
        pieces = backsplash_pieces(b, walls, ceiling_mm)
        area = backsplash_area_m2(pieces)
        if area <= 0:
            continue
        by_material[b["material"]].append((area, pieces))
        band = bands.get(b["wallId"])
        if band:
            cover[b["wallId"]] = cover.get(b["wallId"], 0.0) + sum(
                (x1 - x0) * max(0.0, min(y1, band) - y0) for x0, x1, y0, y1 in pieces) / 1e6

    def expr(items: list[tuple[float, list]]) -> tuple[float, str]:
        total = sum(a for a, _ in items)
        if len(items) == 1 and len(items[0][1]) == 1:
            x0, x1, y0, y1 = items[0][1][0]
            return total, f"{(x1 - x0) / 1000:.2f} m × {(y1 - y0) / 1000:.2f} m = {total:.2f} m²"
        if len(items) == 1:
            return total, f"{total:.2f} m²"
        return total, " + ".join(f"{a:.2f}" for a, _ in items) + f" = {total:.2f} m²"

    n = load_tile_norms()
    fmt = lambda v: f"{int(v):,}".replace(",", " ")  # noqa: E731
    lines: list[ComputedLine] = []
    tile_m2 = 0.0
    if by_material["tile"]:
        tile_m2, text = expr(by_material["tile"])
        shop = _surface_key(catalog, "finish:plitka", "devor")
        shop_price = _price_per(shop, "m2")
        qty = _round2(tile_m2 * TILE_WASTE)
        lines.append(_make_line(
            label="Fartuk plitkasi (o'rtacha narx)" if shop_price else "Fartuk plitkasi",
            formula=f"{text} × {TILE_WASTE:.2f} (chiqindi) = {qty:.2f} m²", qty=qty, unit="m²",
            price_uzs=shop_price or int(n["wall_tile_m2_uzs"]), category="fartuk", is_approximate=True,
            warning=FINISH_STAND_IN_NOTE if shop_price else WALL_TILE_NORM_NOTE,
        ))
        work = int(n["work_backsplash_m2_uzs"])
        lines.append(_make_line(
            label="Ish: fartuk plitkasini terish", formula=f"{_round2(tile_m2):.2f} m² × {fmt(work)} so'm",
            qty=_round2(tile_m2), unit="m²", price_uzs=work, category="fartuk",
        ))
    if by_material["skinali"]:
        glass_m2, text = expr(by_material["skinali"])
        shop = catalog.get("skinali")
        shop_price = _price_per(shop, "m2")
        qty = _round2(glass_m2)
        lines.append(_make_line(
            label=f"Skinali (shisha fartuk): {shop.name_uz}" if shop_price else "Skinali (shisha fartuk)",
            formula=text, qty=qty, unit="m²", price_uzs=shop_price or int(n["skinali_m2_uzs"]), category="fartuk",
            is_approximate=not shop_price, warning=None if shop_price else EXTRAS_NORM_NOTE, **(_shop(shop) if shop_price else {}),
        ))
        work = int(n["work_skinali_m2_uzs"])
        lines.append(_make_line(
            label="Ish: skinali o'rnatish", formula=f"{_qty_text(qty)} m² × {fmt(work)} so'm",
            qty=qty, unit="m²", price_uzs=work, category="fartuk",
        ))
    return lines, tile_m2, cover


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


# A usual bathtub and shower tray, cm (width, depth): what a catalog row with no footprint is read as.
_WET_FOOTPRINT_CM = {"bathtub": (170, 70), "shower": (90, 90)}


# An owned piece the user replaced or removed is physically gone: it takes no floor and no waterproofing.
_GONE = ("replaced", "removed")


def _wet_fixtures(room: "Room", catalog: dict) -> list[dict]:
    """The placed bathtubs and showers, as app.services.waterproofing takes them: where each
    stands and its footprint (the shop row's, a usual one of its kind when it has none)."""
    out = []
    for item in (room.state or {}).get("furniture") or []:
        fid = item.get("furniture_id") if isinstance(item, dict) and owned_status(item) not in _GONE else None
        if not fid:
            continue
        row = catalog.get(furniture_catalog_key(fid))
        if row is not None and not getattr(row, "is_active", False):
            row = None
        role = _fixture_role(fid, row, {fid: str(item["name"])} if item.get("name") else {})
        if role not in _WET_FOOTPRINT_CM:
            continue
        k = _float(item.get("scaleOverride")) or 1
        w_cm, d_cm = _WET_FOOTPRINT_CM[role]
        out.append({
            "x": item.get("x"), "y": item.get("y"), "rotation": item.get("rotation"),
            "w": (_float(getattr(row, "footprint_w", None)) or w_cm) / 100 * k,
            "d": (_float(getattr(row, "footprint_d", None)) or d_cm) / 100 * k,
        })
    return out


def _waterproofing_lines(room: "Room", catalog: "dict | None" = None, floor_already_done: bool = False) -> list[ComputedLine]:
    """A bathroom's waterproofing (spec 2026-11-10): mastic and tape for the floor, the foot of the
    walls and the walls round the bathtub and shower, and the work. Nothing for any other room, and
    nothing once the floor is finished: the seal lies under the floor finish and was laid before it."""
    if floor_already_done or not _is_bathroom(room):
        return []
    from app.services.tile_work import load_tile_norms
    from app.services.waterproofing import waterproof_areas

    catalog = catalog or {}
    n = load_tile_norms()
    a = waterproof_areas(_plumbing_geometry(room), _wet_fixtures(room, catalog), _floor_covering_area_m2(room), _door_widths_m(room))
    if a["total"] <= 0:
        return []
    mastic = catalog.get("gidro_mastika")
    bag = _bag_from_shop(mastic)
    kg_m2 = (_consumption(mastic) if bag else None) or float(n["mastic_kg_m2"])
    kg = a["total"] * kg_m2
    working = (
        f"Pol {a['floor']:.2f} m² + devor tagi {a['base']:.2f} m² + ho'l zona {a['wet']:.2f} m² "
        f"= {a['total']:.2f} m² × {kg_m2:g} kg/m² = {kg:.1f} kg"
    )
    per_kg = None if bag else _price_per(mastic, "kg")
    if bag:
        packs = max(1, math.ceil(kg / bag[0] - 1e-9))
        mastic_line = _make_line(
            label=f"Gidroizolyatsiya mastikasi: {mastic.name_uz}", formula=f"{working} → {packs} dona ({bag[0]:g} kg)",
            qty=packs, unit="dona", price_uzs=bag[1], category="plitka_ish", **_shop(mastic),
        )
    else:
        mastic_line = _make_line(
            label=f"Gidroizolyatsiya mastikasi: {mastic.name_uz}" if per_kg else "Gidroizolyatsiya mastikasi",
            formula=working, qty=math.ceil(kg - 1e-9), unit="kg",
            price_uzs=per_kg or int(n["mastic_kg_uzs"]), category="plitka_ish",
            is_approximate=not per_kg, warning=None if per_kg else TILE_NORM_NOTE,
            **(_shop(mastic) if per_kg else {}),
        )
    tape = catalog.get("gidro_lenta")
    roll_m = _pack_of(tape, "m") if str(getattr(tape, "unit", "")) in _SOLD_BY_PACK_UNITS else None
    tape_price = _price_per(tape, "m")
    metres = math.ceil(a["tape_m"] - 1e-9)
    if roll_m:
        # A roll is bought whole, not by the metre.
        rolls = max(1, math.ceil(a["tape_m"] / roll_m - 1e-9))
        tape_line = _make_line(
            label=f"Gidroizolyatsiya lentasi: {tape.name_uz}", formula=f"{a['tape_m']:.2f} m ÷ {roll_m:g} m → {rolls} rulon",
            qty=rolls, unit="rulon", price_uzs=int(tape.price_uzs), category="plitka_ish", **_shop(tape),
        )
    else:
        tape_line = _make_line(
            label=f"Gidroizolyatsiya lentasi: {tape.name_uz}" if tape_price else "Gidroizolyatsiya lentasi",
            formula=f"{a['tape_m']:.2f} m → {metres} m", qty=metres, unit="m",
            price_uzs=tape_price or int(n["tape_m_uzs"]), category="plitka_ish",
            is_approximate=not tape_price, warning=None if tape_price else TILE_NORM_NOTE,
            **(_shop(tape) if tape_price else {}),
        )
    work_price = int(n["work_waterproof_m2_uzs"])
    work_line = _make_line(
        label="Ish: gidroizolyatsiya", formula=f"{a['total']:.2f} m² × {work_price:,} so'm".replace(",", " "),
        qty=a["total"], unit="m²", price_uzs=work_price, category="plitka_ish",
    )
    return [mastic_line, tape_line, work_line]


@dataclass
class WallpaperRoll:
    """A shop's wallpaper from the studio library (a Wallpaper row) that the estimate can
    price by the roll: it has a roll width, a roll length and a price per roll. Built by
    app.services.estimate_catalog and handed in through ``catalog``."""

    name: str
    price_uzs: int
    roll_width_cm: float
    roll_length_m: float
    store_name: str | None = None
    store_id: str | None = None
    image_url: str | None = None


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


# floorType (the studio's) -> how it is laid and priced, and the shop finishes to price it
# from, best first. Concrete is not bought, so it has no entry.
# The median of every board floor the shops sell, laminate and parquet together
# (app.services.estimate_catalog). The studio's «Parket» lays the same boards as «Laminat»
# (frontend lib/parquetBoards), and the shops' parquet alone is mostly premium: its median
# was a HARO board at 1 068 000 so'm/m², half to nearly all of a room's estimate (phone QA
# 2026-12 K11). No one product of the pool is what the user chose, so the line names none.
BOARD_FLOOR_KEY = "finish:board"
PARQUET_AVG_LABEL = "Parket (o'rtacha narx)"

_DESIGNED_FLOORS: dict[str, tuple[str, tuple[str, ...]]] = {
    "laminate": ("laminat", ("finish:laminat",)),
    "parquet": ("laminat", (BOARD_FLOOR_KEY, "finish:parket", "finish:laminat")),
    "tile": ("plitka", ("finish:plitka",)),
}


def _norm_floor_tile_line(room: "Room") -> ComputedLine:
    """A tile floor when no shop sells tile: the tile at the norm price, approximate, so that the
    estimate does not list the laying work with nothing to lay."""
    from app.services.tile_work import load_tile_norms

    area = _floor_covering_area_m2(room)
    qty = math.ceil(area * TILE_WASTE * 100) / 100.0
    return _make_line(
        label="Pol plitkasi", formula=f"{area:.2f} m² × {TILE_WASTE:.2f} (chiqindi) = {qty:.2f} m²",
        qty=qty, unit="m²", price_uzs=int(load_tile_norms()["wall_tile_m2_uzs"]), category="plitka",
        is_approximate=True, warning=WALL_TILE_NORM_NOTE,
    )


def _designed_floor_lines(
    room: "Room", norms_map: "dict[str, Norm]", catalog: "dict[str, Material]",
) -> list[ComputedLine]:
    """A floor chosen by type in the studio (the AI designer and the ready-made styles do
    this) with no shop product behind it: priced from the median shop product of that
    kind, flagged approximate, with its skirting. Without any such product only the
    skirting is listed. A floor nobody chose (floorConfigured not true) adds nothing."""
    ds = _design_state(room)
    if ds.get("floorConfigured") is not True or _float(room.floor_area) <= 0:
        return []
    laid = _DESIGNED_FLOORS.get(str(ds.get("floorType") or ""))
    if laid is None:
        return []
    kind, keys = laid
    named = True
    if kind == "plitka":
        stand_in, named = _tile_stand_in(catalog, [_floor_tile_size(room)], "pol")
    else:
        key = next((k for k in keys if catalog.get(k) is not None), None)
        stand_in = catalog[key] if key else None
        named = key != BOARD_FLOOR_KEY
    if stand_in is None:
        plinth = _skirting_lines(room, norms_map, catalog.get("plintus"), tile_floor=kind == "plitka")
        return [_norm_floor_tile_line(room), *plinth] if kind == "plitka" else plinth
    if kind == "plitka":
        lines = _tile_lines(room, stand_in, norms_map, catalog.get("plintus"))
    else:
        norm = norms_map.get("laminat") or norms_map.get("parket")
        lines = _laminate_lines(room, stand_in, norm, norms_map, catalog.get("plintus"))
    lines[0].is_approximate = True
    lines[0].warning = FINISH_STAND_IN_NOTE
    if not named:
        # The median of every tile (or board floor) in the shops: no one of them is what the user chose.
        lines[0].label = "Pol plitkasi (o'rtacha narx)" if kind == "plitka" else PARQUET_AVG_LABEL
        lines[0].material_id = None
        lines[0].store_name = lines[0].store_id = lines[0].image_url = None
    elif lines[0].store_name is None:
        src = _source(stand_in)
        lines[0].store_name, lines[0].store_id = src["store_name"], src["store_id"]
        lines[0].image_url = lines[0].image_url or src["image_url"]
    return lines


def _galtel_line(room: "Room", material: "Material | None" = None) -> ComputedLine | None:
    """Ceiling cornice (galtel): the whole perimeter, doors included (it runs above them).
    Only when the studio draws one: designState.cornice is an object with a profile id; a
    plain absence or null means none. Priced from the shop's "galtel" product (by the metre,
    or in strips of a known length), otherwise from a standard strip, flagged approximate."""
    cornice = _design_state(room).get("cornice")
    perimeter = _float(room.perimeter)
    if not isinstance(cornice, dict) or not cornice.get("id") or perimeter <= 0:
        return None
    profile = re.sub(r"^([a-z]+)(\d+)$", lambda m: f"{m.group(1).upper()} {m.group(2)}", str(cornice["id"]))
    working = f"Perimetr {perimeter:.2f} m"

    if material is not None and str(getattr(material, "unit", "")) == "m":
        metres = math.ceil(perimeter)
        return _make_line(
            label=f"Galtel: {material.name_uz}", formula=f"{working} → {metres} m",
            qty=metres, unit="m", price_uzs=int(material.price_uzs), category="shift",
            is_approximate=False, **_shop(material),
        )
    strip_m = _pack_of(material, "m")
    if strip_m and str(getattr(material, "unit", "")) in _SOLD_BY_PACK_UNITS:
        pieces = math.ceil(perimeter / strip_m)
        return _make_line(
            label=f"Galtel: {_named(material.name_uz, f'{strip_m:g} m')}",
            formula=f"{working} ÷ {strip_m:g} m → {pieces} dona",
            qty=pieces, unit="dona", price_uzs=int(material.price_uzs), category="shift",
            is_approximate=False, **_shop(material),
        )

    pieces = math.ceil(perimeter / GALTEL_PIECE_M)
    return _make_line(
        label=f"Galtel {profile} ({GALTEL_PIECE_M:g} m dona)",
        formula=f"{working} ÷ {GALTEL_PIECE_M:g} m → {pieces} dona",
        qty=pieces, unit="dona", price_uzs=GALTEL_PIECE_PRICE_UZS, category="shift",
        is_approximate=True,
        warning="Taxminiy narx — galtel do'kondan tanlanmagan, bozordagi o'rtacha 2 m polosa narxi olindi.",
    )


def _galtel_work_line(room: "Room") -> ComputedLine | None:
    """«Ish: galtel o'rnatish» (2026-12-05): the whole perimeter, as _galtel_line lays it, only
    when the studio draws a cornice."""
    cornice = _design_state(room).get("cornice")
    if not isinstance(cornice, dict) or not cornice.get("id"):
        return None
    return _finish_work_line("Ish: galtel o'rnatish", _float(room.perimeter), "m", "work_galtel_m_uzs", "shift")


# Openings that are fitted with a window frame: a window, and a balcony door (a glazed unit too).
_WINDOW_LIKE = ("deraza", "balkon")


def _install_work_lines(room: "Room") -> list[ComputedLine]:
    """«Ish: eshik o'rnatish» per door and «Ish: deraza o'rnatish» per m² of window and balcony
    opening (2026-12-05), from the openings stored in the room's own geometry.

    A shared door is fitted once, by the room that owns it. A doorway between two rooms is
    stored in the room it was drawn in; the neighbour only borrows it at render time
    (frontend lib/borrowedOpenings, never saved), and a room created through a wall with a
    door gets no copy of its own (lib/sharedOpenings connectingDoorFor). An opening marked
    ``bare`` is such a hole another room draws (a borrowed copy, or the neighbour's duplicate
    of a door already drawn from the other side): nothing to fit here, so it is skipped.
    """
    doors = 0
    window_m2 = 0.0
    for wall in (room.geometry or {}).get("walls", []) or []:
        for el in wall.get("elements", []) or []:
            if not isinstance(el, dict) or el.get("bare"):
                continue
            if el.get("type") == "eshik":
                doors += 1
            elif el.get("type") in _WINDOW_LIKE:
                window_m2 += _to_metres(_float(el.get("width"))) * _to_metres(_float(el.get("height")))
    return [ln for ln in (
        _finish_work_line("Ish: eshik o'rnatish", doors, "dona", "work_door_uzs", "boshqa"),
        _finish_work_line("Ish: deraza o'rnatish", window_m2, "m²", "work_window_m2_uzs", "boshqa", is_approximate=True),
    ) if ln is not None]


# Which shop category an opening takes: a door a door; a window or a balcony door (a glazed
# unit, as _WINDOW_LIKE fits it) a window.
_OPENING_PRODUCT = {"eshik": ("eshik", "Eshik"), "deraza": ("deraza", "Deraza"), "balkon": ("deraza", "Deraza")}


def _opening_product_lines(room: "Room", materials_map: "dict[str, Material] | None") -> list[ComputedLine]:
    """«Eshik: <name>» / «Deraza: <name>»: the shop door or window picked for each opening
    (2026-12-14), by the piece at the shop's price, one line per product counting the openings
    that picked it. An opening with no pick, a product not loaded (not approved), of the wrong
    category or not sold by the piece adds nothing: no stand-in price is guessed for a door."""
    picked: dict[str, tuple["Material", str, int]] = {}
    for el in _openings(room):
        if el.get("bare"):
            continue
        want = _OPENING_PRODUCT.get(str(el.get("type")))
        key = _uuid_text(el.get("shop_material_id"))
        material = (materials_map or {}).get(key) if key and want else None
        if material is None or str(getattr(material, "category", "")) != want[0] or str(material.unit) != "dona":
            continue
        _, label, n = picked.get(key, (material, want[1], 0))
        picked[key] = (material, label, n + 1)
    return [
        _make_line(
            label=f"{label}: {material.name_uz}",
            formula=f"{n} dona × {int(material.price_uzs):,} so'm".replace(",", " "),
            qty=n, unit="dona", price_uzs=int(material.price_uzs), category="eshik_deraza",
            **_shop(material),
        )
        for material, label, n in picked.values()
    ]


def _tile_lines(
    room: "Room",
    material: "Material",
    norms_map: "dict[str, Norm]",
    plinth_material: "Material | None" = None,
) -> list[ComputedLine]:
    """Plitka (floor tile) + plinth — a tiled room's walls meet the floor
    same as a laminate one's; it used to get no skirting board line at all."""
    floor_area = _floor_covering_area_m2(room)
    # 2-decimal precision with tiyin math
    m2_tiyin = math.ceil(floor_area * TILE_WASTE * 100)   # 2-decimal fixed-point
    m2_needed = m2_tiyin / 100.0
    if _pack_of(material, "m2"):
        # Sold in whole boxes of a stated m² (review #22): rounded up to full boxes.
        qty, unit, price, boxes = _tile_boxes(m2_needed, material, int(material.price_uzs))
        tile_line = _make_line(
            label=f"Plitka: {material.name_uz}",
            formula=f"{floor_area:.2f} m² × {TILE_WASTE:.2f} (chiqindi) = {m2_needed:.2f} m²{boxes}",
            qty=qty, unit=unit, price_uzs=price, category="plitka",
            material_id=str(material.id), **_source(material),
        )
        return [tile_line, *_skirting_lines(room, norms_map, plinth_material, tile_floor=True)]

    # Integer tiyin arithmetic for money
    price_tiyin = int(material.price_uzs) * 100
    subtotal_tiyin = m2_tiyin * int(material.price_uzs)
    subtotal_uzs = subtotal_tiyin // 100

    tile_line = ComputedLine(
        label=f"Plitka: {material.name_uz}",
        formula=(
            f"{floor_area:.2f} m² × {TILE_WASTE:.2f} (chiqindi) "
            f"= {m2_needed:.2f} m²"
        ),
        qty=m2_needed,
        unit="m²",
        unit_price_uzs=int(material.price_uzs),
        subtotal_uzs=subtotal_uzs,
        category="plitka",
        material_id=str(material.id),
        **_source(material),
    )
    return [tile_line, *_skirting_lines(room, norms_map, plinth_material, tile_floor=True)]


def furniture_catalog_key(furniture_id: str) -> str:
    """The ``catalog`` key of the shop Furniture row whose id is *furniture_id* (see
    app.services.estimate_catalog.load_furniture_catalog)."""
    return f"furniture:{furniture_id}"


PLUMBING_ROLES = ("bathtub", "sink", "toilet", "shower", "bidet")
# "Ish: <fixture> o'rnatish": the fixture's plain Uzbek name.
FIXTURE_WORK_NAMES = {"bathtub": "vanna", "sink": "rakovina", "toilet": "unitaz", "shower": "dush", "bidet": "bide"}


def _work_names(kitchen: bool) -> dict[str, str]:
    """The fixtures' plain names; a kitchen's sink is a "moyka", not a basin (kitchen re-check 2026-11-19 R3)."""
    return {**FIXTURE_WORK_NAMES, "sink": "moyka"} if kitchen else FIXTURE_WORK_NAMES
PLUMBING_RESERVE = 1.15
# A fixture's own parts (2026-11-13), by kind of fixture: (shop key, how many per fixture). A shower
# cabin or panel comes with its mixer; a kitchen sink takes the kitchen mixer and trap.
FIXTURE_PARTS: dict[str, tuple[tuple[str, int], ...]] = {
    "sink": (("smesitel_rakovina", 1), ("sifon_rakovina", 1), ("podvodka", 2)),
    "kitchen_sink": (("smesitel_oshxona", 1), ("sifon_oshxona", 1), ("podvodka", 2)),
    "bathtub": (("smesitel_vanna", 1), ("sifon_vanna", 1)),
    "shower": (("smesitel_dush", 1), ("sifon_dush", 1)),
    "shower_own_mixer": (("sifon_dush", 1),),
    "toilet": (("gofra_unitaz", 1), ("podvodka", 1)),
    # Hangs on a frame, which holds the cistern, the pan connector and the hose.
    "toilet_wall_hung": (("installyatsiya", 1),),
    "bidet": (("smesitel_bide", 1), ("sifon_rakovina", 1), ("podvodka", 2)),
}
# The word a fixture is counted by in a part's formula ("2 rakovina + 1 bide = 3 dona ...").
FIXTURE_PART_WORDS = {
    "sink": "rakovina", "kitchen_sink": "moyka", "bathtub": "vanna", "shower": "dush",
    "shower_own_mixer": "dush", "toilet": "unitaz", "toilet_wall_hung": "unitaz", "bidet": "bide",
}
FIXTURE_PART_LABELS = {
    "smesitel_rakovina": "Rakovina smesiteli", "smesitel_oshxona": "Oshxona smesiteli",
    "smesitel_vanna": "Vanna va dush smesiteli", "smesitel_dush": "Dush smesiteli", "smesitel_bide": "Gigiyenik smesitel",
    "sifon_rakovina": "Rakovina sifoni", "sifon_oshxona": "Oshxona sifoni", "sifon_vanna": "Vanna sifoni",
    "sifon_dush": "Dush poddoni sifoni", "gofra_unitaz": "Unitaz gofrasi", "podvodka": "Ulash shlangi (podvodka)",
    "installyatsiya": "Installyatsiya (osma unitaz uchun)",
    "trap_pol": "Pol trapi",
}
# A toilet that hangs on the wall (on a frame).
_WALL_HUNG = re.compile(r"osma|подвес|wall[- ]?hung|installyats|инсталляц", re.I)
# A shower sold with its own mixer: a cabin or a shower panel.
_OWN_MIXER = re.compile(r"kabin|кабин|cabin|panel|панел", re.I)
# A shower sold with its own glass, so it takes no screen (2026-11-18): a cabin, a panel, or a set named so.
_OWN_GLASS = re.compile(r"kabin|кабин|cabin|panel|панел|shishali|стекл|glass", re.I)
# A bath sold with its own glass screen (2026-11-18: the catalog's, named "(shishali)"); narrower than a
# shower's, as a "vanna paneli" is a bath's front panel (frontend lib/showerScreens bathHasOwnGlass).
_BATH_OWN_GLASS = re.compile(r"shishali|стекл|glass", re.I)
PIPE_LABELS = {
    "drain_50": "Kanalizatsiya quvuri Ø50",
    "drain_110": "Kanalizatsiya quvuri Ø110",
    "water_20": "Suv quvuri PPR Ø20",
}
PLUMBING_NORM_WARNING = "Narx taxminiy — do'konda bu quvur topilmadi, o'rtacha narx olindi."


def _fixture_role(furniture_id: str, row: object, names: dict[str, str]) -> str | None:
    """The plumbing role of a placed piece (bathtub, sink, ...), or None for anything else. Read
    from its name the same way the studio reads it (lib/furnitureRole.ts)."""
    from app.services.ai_designer import infer_role  # ai_designer imports this module

    name = (getattr(row, "name_uz", None) if row is not None else None) or names.get(furniture_id) or furniture_id
    role = infer_role(getattr(row, "category", None) if row is not None else None, str(name))
    return role if role in PLUMBING_ROLES else None


def _kitchen_set_line(item: dict, row: object) -> "ComputedLine | None":
    """A kitchen set's line, or None for any other piece (prod e2e 2026-11-18). A kitchen set is made
    to measure and sold by the running metre: the catalog price over the catalog length, times the
    length the studio fitted to the wall (the placed piece's ``lengthCm``; its whole length without one)."""
    from app.services.ai_designer import infer_role  # ai_designer imports this module

    if row is None or not getattr(row, "is_active", False):
        return None
    if infer_role(getattr(row, "category", None), str(getattr(row, "name_uz", "") or "")) != "kitchen_set":
        return None
    price = getattr(row, "price_uzs", None)
    catalog_m = (_float(getattr(row, "footprint_w", None)) or 0) / 100
    if not price or price <= 0 or catalog_m <= 0:
        return None
    k = _float(item.get("scaleOverride")) or 1
    fitted_cm = _float(item.get("lengthCm"))
    fitted_m = round((fitted_cm / 100) if fitted_cm and fitted_cm > 0 else catalog_m * k, 2)
    per_m = round(int(price) / catalog_m)
    fmt = lambda n: f"{n:,}".replace(",", " ")  # noqa: E731
    return _make_line(
        label=f"Jihoz: {row.name_uz}",
        formula=f"{fmt(int(price))} so'm ÷ {catalog_m:.2f} m = {fmt(per_m)} so'm/m × {fitted_m:.2f} m",
        qty=fitted_m, unit="m", price_uzs=per_m, category="jihoz", **_source(row),
    )


# Cabinet furniture that comes flat-packed and is assembled on site (2026-12-05), by what the piece
# is for (ai_designer.infer_role, read from its name, then its shop category): wardrobes, shelving
# and chests of drawers, beds, bedside tables, TV stands, desks. Not upholstered pieces (a sofa,
# an armchair), chairs, tables, rugs, decor, appliances or plumbing; a kitchen set is assembled by
# the metre, on a line of its own.
ASSEMBLED_FURNITURE_ROLES: frozenset[str] = frozenset({"wardrobe", "shelf", "bed", "nightstand", "tv_unit", "desk"})


def _furniture_role(row: object, name: str) -> str:
    from app.services.ai_designer import infer_role  # ai_designer imports this module

    return infer_role(getattr(row, "category", None) if row is not None else None, str(name))


def _furniture_lines(room: "Room", catalog: "dict | None" = None) -> list[ComputedLine]:
    """One line per distinct placed furniture item (qty = how many placed).

    Reads room.state['furniture'] — the array PlacedFurniture entries the
    studio saves, each carrying a furniture_id slug. A piece from a shop's
    catalog (a Furniture row, id a UUID) handed in through ``catalog`` under
    furniture_catalog_key(id) names its shop and is labelled from the row; it
    is priced at the row's current ``price_uzs`` when it has one, so a shop's
    price change reaches the estimate. A row that is inactive (or missing:
    deleted since it was placed) is ignored. Otherwise, in order of
    preference:
      1. A per-item ``unitPriceUzs`` snapshot on the placed entry itself —
         set at import time for a user's own uploaded model, since there is
         no shared slug to look up a price by (each upload mints its own id).
      2. FURNITURE_CATALOG_PRICES_UZS, for built-in catalog slugs.
      3. furniture_fallback_price (by name and role, else FURNITURE_FALLBACK_PRICE_UZS), flagged approximate rather than
         silently omitted — an "equipment" total that quietly excludes some
         of the room's own furniture would be misleading, not just
         incomplete.
    """
    state: dict = room.state or {}
    placed: list = state.get("furniture") or []
    if not placed:
        return []

    counts: dict[str, int] = {}
    names: dict[str, str] = {}
    snapshot_prices: dict[str, int] = {}
    lines: list[ComputedLine] = []
    for item in placed:
        if not isinstance(item, dict) or is_owned(item):
            continue  # a piece the room already held is never bought (room scan)
        fid = item.get("furniture_id")
        if not fid:
            continue
        kitchen = _kitchen_set_line(item, (catalog or {}).get(furniture_catalog_key(fid)))
        if kitchen is not None:
            lines.append(kitchen)
            continue
        counts[fid] = counts.get(fid, 0) + 1
        name = item.get("name")
        if name and fid not in names:
            names[fid] = str(name)
        snap = item.get("unitPriceUzs")
        if isinstance(snap, (int, float)) and snap > 0 and fid not in snapshot_prices:
            snapshot_prices[fid] = int(snap)

    for furniture_id, qty in sorted(counts.items()):
        row = (catalog or {}).get(furniture_catalog_key(furniture_id))
        if row is not None and not getattr(row, "is_active", False):
            row = None
        if _fixture_role(furniture_id, row, names) is not None:
            continue  # listed under "santexnika" by _plumbing_lines
        row_price = getattr(row, "price_uzs", None) if row is not None else None
        price = (
            (int(row_price) if row_price and row_price > 0 else None)
            or snapshot_prices.get(furniture_id)
            or FURNITURE_CATALOG_PRICES_UZS.get(furniture_id)
        )
        is_approximate = price is None
        label = (getattr(row, "name_uz", None) if row is not None else None) or names.get(furniture_id) or furniture_id
        if price is None:
            price = furniture_fallback_price(row, label)
        lines.append(_make_line(
            label=f"Jihoz: {label}",
            formula=f"{qty} dona × {price:,} so'm".replace(",", " "),
            qty=qty,
            unit="dona",
            price_uzs=price,
            category="jihoz",
            **(_source(row) if row is not None else {}),
            is_approximate=is_approximate,
            warning=(
                "Narx taxminiy — bu jihoz uchun aniq narx bazada yo'q."
                if is_approximate else None
            ),
        ))
    return lines


def _assembly_work_lines(room: "Room", catalog: "dict | None", furniture: list[ComputedLine]) -> list[ComputedLine]:
    """«Ish: mebel yig'ish» per piece of cabinet furniture (ASSEMBLED_FURNITURE_ROLES) and «Ish: oshxona
    garniturasini yig'ish» per running metre of kitchen set (2026-12-05), both approximate.
    *furniture* is _furniture_lines' answer for the room: a kitchen set is its line by the metre."""
    kitchen_m = sum(ln.qty for ln in furniture if ln.category == "jihoz" and ln.unit == "m")
    names: dict[str, str] = {}
    assembled = 0
    for item in (room.state or {}).get("furniture") or []:
        if not isinstance(item, dict) or not item.get("furniture_id") or is_owned(item):
            continue
        fid = item["furniture_id"]
        if item.get("name") and fid not in names:
            names[fid] = str(item["name"])
        row = (catalog or {}).get(furniture_catalog_key(fid))
        if row is not None and not getattr(row, "is_active", False):
            row = None
        if row is not None and _kitchen_set_line(item, row) is not None:
            continue
        if _fixture_role(fid, row, names) is not None:
            continue
        name = (getattr(row, "name_uz", None) if row is not None else None) or names.get(fid) or fid
        if _furniture_role(row, name) in ASSEMBLED_FURNITURE_ROLES:
            assembled += 1
    return [ln for ln in (
        _finish_work_line("Ish: mebel yig'ish", assembled, "dona", "work_furniture_assembly_uzs", "jihoz",
                          is_approximate=True),
        _finish_work_line("Ish: oshxona garniturasini yig'ish", kitchen_m, "m", "work_kitchen_set_m_uzs", "jihoz",
                          is_approximate=True),
    ) if ln is not None]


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


PLUMBING_FITTINGS_WARNING = "Narx taxminiy — fitinglar uchun o'rtacha narx olindi."


def _saved_riser(state: dict, geometry: dict) -> tuple[str, float] | None:
    """The riser the studio saved with the room (``plumbingRiser``: it knows which corner is nearest
    the door), when it is on a wall the room still has."""
    saved = state.get("plumbingRiser")
    if not isinstance(saved, dict):
        return None
    ids = {str(w.get("id")) for w in geometry.get("walls") or [] if isinstance(w, dict)}
    if str(saved.get("wallId")) not in ids:
        return None
    return (str(saved["wallId"]), _float(saved.get("positionMm")))


def _derived_points(room: "Room", catalog: dict, names: dict[str, str]) -> list[dict]:
    """A room saved before plumbing existed (no ``plumbing`` key): its fixtures' points, worked out
    as the studio works them out (app.services.plumbing.fixture_points), so its estimate has the
    pipes without the room being opened first. The studio saves the same points when it is opened."""
    from app.services.plumbing import fixture_points

    geometry = _plumbing_geometry(room)
    out: list[dict] = []
    for item in (room.state or {}).get("furniture") or []:
        fid = item.get("furniture_id") if isinstance(item, dict) and not is_owned(item) else None
        if not fid:
            continue
        row = catalog.get(furniture_catalog_key(fid))
        if row is not None and not getattr(row, "is_active", False):
            row = None
        role = _fixture_role(fid, row, {**names, **({fid: str(item["name"])} if item.get("name") else {})})
        if role is None:
            continue
        depth = (_float(getattr(row, "footprint_d", None)) or 60) / 100 * (_float(item.get("scaleOverride")) or 1)
        out.extend(fixture_points(item, role, depth, geometry))
    return out


# The fittings counted from the pipe scheme, in the order they are listed (spec 2026-11-11).
PLUMBING_FITTING_LABELS = {
    "tee_20": "PPR troynik Ø20",
    "elbow_20": "PPR burchak Ø20",
    "outlet_20": "Suv rozetkasi Ø20",
    "valve_20": "Sharli kran Ø20",
    "tee_50": "Kanalizatsiya troynigi Ø50",
    "elbow_50": "Kanalizatsiya burchagi Ø50",
    "tee_110_50": "Kanalizatsiya troynigi Ø110/50",
    "elbow_110": "Kanalizatsiya burchagi Ø110",
}


def _fitting_formula(key: str, why: dict, count: int) -> str:
    """Where a fitting's count comes from, in the words smeta_text translates: only the parts that are
    not zero, and "= n dona" when there are two (review minors 2 and 3)."""
    def terms(*parts: tuple[int, str]) -> str:
        shown = [f"{n} {word}" for n, word in parts if n]
        return " + ".join(shown) + (f" = {count} dona" if len(shown) > 1 else "")

    if key == "tee_20":
        return terms((why["branches"], "tarmoq"), (why["riser"], "stoyak"))
    if key in ("elbow_20", "elbow_50"):
        return terms((why["corners"], "xona burchagi"), (why["ends"], "magistral uchi"))
    if key == "elbow_110":
        return terms((why["toilets"], "unitaz"), (why["corners"], "xona burchagi"))
    return {
        "outlet_20": f"{why.get('points', 0)} nuqta", "valve_20": f"{why.get('lines', 0)} liniya",
        "tee_50": f"{why.get('branches', 0)} tarmoq", "tee_110_50": f"{why.get('joins', 0)} ulanish",
    }[key]


def plumbing_prices(catalog: dict, norms: dict) -> dict:
    """Every price the pipe money is made of, from one place (spec 2026-11-24 D): the estimate's pipe,
    fitting, collector and chase lines read it, and the studio gets it served, so what it shows for a
    pipe choice is what the estimate will say. A shop's per-metre pipe wins over the norm; the shop
    collector is None unless it is sold by the piece at a price."""
    pipes = {}
    for kind in ("water_20", "drain_50", "drain_110"):
        pipes[kind] = _price_per(catalog.get(f"pipe:{kind}"), "m") or int(norms["pipe_m_uzs"][kind])
    shop = catalog.get("kollektor")
    shop_uzs = int(shop.price_uzs) if shop is not None and str(getattr(shop, "unit", "")) == "dona" and int(shop.price_uzs) > 0 else None
    c = norms["collector"]
    return {
        "reserve": PLUMBING_RESERVE,
        "pipe_m_uzs": pipes,
        "fitting_uzs": {k: int(v) for k, v in norms["fitting_uzs"].items()},
        "collector": {"shop_uzs": shop_uzs, "base_uzs": int(c["base_uzs"]), "outlet_uzs": int(c["outlet_uzs"]), "work_uzs": int(c["work_uzs"])},
        "chase_m_uzs": {k: int(norms["work_chase_m_uzs"][k]) for k in ("water_20", "drain_50")},
    }


def _plumbing_lines(room: "Room", catalog: "dict | None" = None) -> list[ComputedLine]:
    """The "santexnika" section: each fixture placed (priced like furniture), the pipes of the room's
    pipe scheme (spec 2026-11-11: a trunk per pipe kind along the walls and a branch to each point,
    ×1.15 reserve), the fittings counted from that scheme by type, and the plumber's work per point
    and per fixture. A shop pipe product under "pipe:<kind>" prices its line; otherwise the norm
    does, flagged approximate."""
    from app.services.bathroom_extras import load_bathroom_extras_norms
    from app.services.pipe_scheme import pipe_scheme, route_of, sound_point
    from app.services.plumbing import load_plumbing_norms, riser_spot
    from app.services.towel_rail import is_electric, rail_points, valid_rails
    from app.services.washer import is_dishwasher, is_kitchen_sink, valid_washers, washer_points

    catalog = catalog or {}
    state: dict = room.state or {}
    norms = load_plumbing_norms()
    prices = plumbing_prices(catalog, norms)
    lines: list[ComputedLine] = []
    # Heated towel rails hung on the walls (spec 2026-11-10): not furniture, a list of their own.
    geometry = _plumbing_geometry(room)
    rails = valid_rails(state.get("towelRails"), geometry)
    # Heated by water or electric (2026-11-14): an electric one has no water points, and lines of its own.
    electric_rails = [r for r in rails if is_electric(r)]
    rails = [r for r in rails if not is_electric(r)]
    # Washing machines (spec 2026-11-13): a list of their own too; the machine itself is not priced.
    washers = valid_washers(state.get("washers"), geometry)
    # A dishwasher (2026-11-16) is one of them, priced by lines of its own; its points are the same kind.
    dishwashers = [m for m in washers if is_dishwasher(m)]
    # A kitchen sink (kitchen QA 2026-11-18): on a wall like them, priced as a kitchen's sink fixture.
    kitchen_sinks = [m for m in washers if is_kitchen_sink(m)]
    machines = [m for m in washers if not is_dishwasher(m) and not is_kitchen_sink(m)]

    # Fixtures, one line per distinct piece; and how many of each role for the work lines.
    counts: dict[str, int] = {}
    names: dict[str, str] = {}
    snapshots: dict[str, int] = {}
    for item in state.get("furniture") or []:
        fid = item.get("furniture_id") if isinstance(item, dict) and not is_owned(item) else None
        if not fid:
            continue
        counts[fid] = counts.get(fid, 0) + 1
        if item.get("name") and fid not in names:
            names[fid] = str(item["name"])
        snap = item.get("unitPriceUzs")
        if isinstance(snap, (int, float)) and snap > 0 and fid not in snapshots:
            snapshots[fid] = int(snap)
    roles: dict[str, int] = {}
    # The same fixtures by the parts they need (FIXTURE_PARTS).
    part_kinds: dict[str, int] = {}
    # The showers a screen can be put on: not those sold with their own glass.
    screen_showers = 0
    screen_baths = 0
    kitchen = _is_kitchen(room)
    for fid, qty in sorted(counts.items()):
        row = catalog.get(furniture_catalog_key(fid))
        if row is not None and not getattr(row, "is_active", False):
            row = None
        role = _fixture_role(fid, row, names)
        if role is None:
            continue
        roles[role] = roles.get(role, 0) + qty
        kind = _part_kind(role, (getattr(row, "name_uz", None) if row is not None else None) or names.get(fid) or fid, kitchen)
        part_kinds[kind] = part_kinds.get(kind, 0) + qty
        if role == "bathtub" and not _BATH_OWN_GLASS.search((getattr(row, "name_uz", None) if row is not None else None) or names.get(fid) or fid):
            screen_baths += qty
        if role == "shower" and not _OWN_GLASS.search((getattr(row, "name_uz", None) if row is not None else None) or names.get(fid) or fid):
            screen_showers += qty
        row_price = getattr(row, "price_uzs", None) if row is not None else None
        price = (int(row_price) if row_price and row_price > 0 else None) or snapshots.get(fid) or FURNITURE_CATALOG_PRICES_UZS.get(fid)
        approx = price is None
        label = (getattr(row, "name_uz", None) if row is not None else None) or names.get(fid) or fid
        price = price or furniture_fallback_price(row, label)
        lines.append(_make_line(
            label=f"Santexnika: {label}",
            formula=f"{qty} dona × {price:,} so'm".replace(",", " "),
            qty=qty, unit="dona", price_uzs=price, category="santexnika",
            **(_source(row) if row is not None else {}),
            is_approximate=approx,
            warning="Narx taxminiy — bu jihoz uchun aniq narx bazada yo'q." if approx else None,
        ))

    if kitchen_sinks:
        # Its mixer, trap and hoses, and the work to fit it; the sink itself is the kitchen set's.
        roles["sink"] = roles.get("sink", 0) + len(kitchen_sinks)
        part_kinds["kitchen_sink"] = part_kinds.get("kitchen_sink", 0) + len(kitchen_sinks)

    floor_drain = _design_state(room).get("floorDrain") is True
    lines.extend(_fixture_part_lines(part_kinds, catalog, norms, floor_drain))
    if machines:
        n = len(machines)
        for key, label in (("kran_kir", "Kir yuvish mashinasi krani"), ("sifon_kir", "Kir yuvish mashinasi sifoni")):
            lines.append(_piece_line(label, catalog.get(key), int(norms["part_uzs"][key]), "santexnika", qty=n, why=f"{n} mashina"))
    if dishwashers:
        n = len(dishwashers)
        for key, label in (("kran_idish", "Idish yuvish mashinasi krani (uchlik bilan)"), ("sifon_idish", "Idish yuvish mashinasi sifoni (chiqishli)")):
            lines.append(_piece_line(label, catalog.get(key), int(norms["part_uzs"][key]), "santexnika", qty=n, why=f"{n} mashina"))

    if rails:
        lines.extend(_rail_lines("Sochiq quritgich", rails, catalog.get("sochiq_quritgich"), load_bathroom_extras_norms()["towel_rail_uzs_by_size"]))

    # Pipes, from the points saved with the room.
    # A fixture's point whose fixture is gone (a design replaced it) belongs to nothing: not priced.
    placed_ids = {item.get("id") for item in state.get("furniture") or [] if isinstance(item, dict) and not is_owned(item)}
    saved_points = state.get("plumbing") if "plumbing" in state else _derived_points(room, catalog, names)
    points = [
        p for p in saved_points or []
        if isinstance(p, dict) and p.get("wallId") and not p.get("railId") and not p.get("washerId")
        and (not p.get("fixtureId") or p.get("fixtureId") in placed_ids)
    ]
    # A rail's two points are never saved: they are worked out from the rail, as the studio does.
    points += rail_points(rails, geometry)
    # So are a washing machine's (lib/washer.ts).
    points += washer_points(washers, geometry)
    if points:
        riser = _saved_riser(state, geometry) or riser_spot(geometry, None)
        # One scheme for the room (spec 2026-11-11): a trunk per pipe kind and a branch to each point.
        collector = _design_state(room).get("waterScheme") == "collector"
        route = route_of(_design_state(room))
        scheme = pipe_scheme(geometry, riser, points, collector, route)
        for kind in ("drain_50", "drain_110", "water_20"):
            pipe = scheme["pipes"][kind]
            mm = pipe["trunkMm"] + pipe["branchMm"]
            if mm <= 0:
                continue
            metres = _round2(mm / 1000 * PLUMBING_RESERVE)
            shop = catalog.get(f"pipe:{kind}")
            shop_price = _price_per(shop, "m")
            price = prices["pipe_m_uzs"][kind]
            lines.append(_make_line(
                label=f"{PIPE_LABELS[kind]}: {shop.name_uz}" if shop_price else PIPE_LABELS[kind],
                formula=(f"Magistral {pipe['trunkMm'] / 1000:.2f} m + tik bo'laklar {pipe['branchMm'] / 1000:.2f} m"
                         f" = {mm / 1000:.2f} m × {PLUMBING_RESERVE} = {metres:.2f} m"),
                qty=metres, unit="m", price_uzs=price, category="santexnika",
                is_approximate=not shop_price,
                warning=None if shop_price else PLUMBING_NORM_WARNING,
                **(_shop(shop) if shop_price else {}),
            ))
        for key, label in PLUMBING_FITTING_LABELS.items():
            count = scheme["fittings"][key]
            if count <= 0:
                continue
            lines.append(_make_line(
                label=label, formula=_fitting_formula(key, scheme["why"][key], count), qty=count, unit="dona",
                price_uzs=prices["fitting_uzs"][key], category="santexnika",
                is_approximate=True, warning=PLUMBING_FITTINGS_WARNING,
            ))
        lines.extend(_collector_lines(scheme["collectors"], catalog, norms))
        if _design_state(room).get("pipesInWall") is not False:
            lines.extend(_chase_lines(scheme["pipes"], norms, route.get("waterTrunk") == "floor"))
        # The plumber connects the points the scheme can read; one with no height or place is not priced.
        n = sum(1 for p in points if sound_point(p))
    if points and n:
        lines.append(_make_line(
            label="Ish: nuqtani ulash",
            formula=f"{n} nuqta × {int(norms['work_point_uzs']):,} so'm".replace(",", " "),
            qty=n, unit="nuqta", price_uzs=int(norms["work_point_uzs"]), category="santexnika",
        ))

    for role in PLUMBING_ROLES:
        if role not in roles:
            continue
        price = int(norms["work_fixture_uzs"][role])
        lines.append(_make_line(
            label=f"Ish: {_work_names(kitchen)[role]} o'rnatish",
            formula=f"{roles[role]} dona × {price:,} so'm".replace(",", " "),
            qty=roles[role], unit="dona", price_uzs=price, category="santexnika",
        ))
    owned_roles = _owned_plumbing_removals(room, catalog)
    owned_named = scan_reviewed(room) or bool(owned_roles)
    if _design_state(room).get("plumbingDemolition") is True and (roles or (owned_named and owned_roles)):
        demolition = _demolition_lines(roles, norms, kitchen)
        # Owned fixtures name the old ones themselves: the checkbox keeps only the old pipes.
        lines.extend(demolition[1:] if owned_named else demolition)
    lines.extend(_owned_fixture_removal_lines(owned_roles, norms, kitchen))
    mixers = sum(n for kind, n in part_kinds.items() if any(k.startswith("smesitel_") for k, _ in FIXTURE_PARTS[kind]))
    if mixers:
        price = int(norms["work_mixer_uzs"])
        lines.append(_make_line(
            label="Ish: smesitel o'rnatish",
            formula=f"{mixers} smesitel × {price:,} so'm".replace(",", " "),
            qty=mixers, unit="dona", price_uzs=price, category="santexnika",
        ))
    frames = part_kinds.get("toilet_wall_hung", 0)
    if frames:
        price = int(norms["work_frame_uzs"])
        lines.append(_make_line(
            label="Ish: installyatsiya o'rnatish",
            formula=f"{frames} dona × {price:,} so'm".replace(",", " "),
            qty=frames, unit="dona", price_uzs=price, category="santexnika",
        ))
        lines.extend(_frame_box_lines(frames, catalog, norms))
    showers = part_kinds.get("shower", 0) + part_kinds.get("shower_own_mixer", 0)
    if floor_drain and showers:
        price = int(norms["work_floor_drain_uzs"])
        lines.append(_make_line(
            label="Ish: trap o'rnatish",
            formula=f"{showers} dona × {price:,} so'm".replace(",", " "),
            qty=showers, unit="dona", price_uzs=price, category="santexnika",
        ))
        lines.extend(_shower_slope_lines(_shower_zones(state, catalog, names), catalog, norms))
    if machines:
        price = int(norms["work_washer_uzs"])
        lines.append(_make_line(
            label="Ish: kir yuvish mashinasini ulash",
            formula=f"{len(machines)} dona × {price:,} so'm".replace(",", " "),
            qty=len(machines), unit="dona", price_uzs=price, category="santexnika",
        ))
    if dishwashers:
        price = int(norms["work_dishwasher_uzs"])
        lines.append(_make_line(
            label="Ish: idish yuvish mashinasini ulash",
            formula=f"{len(dishwashers)} dona × {price:,} so'm".replace(",", " "),
            qty=len(dishwashers), unit="dona", price_uzs=price, category="santexnika",
        ))
    if _design_state(room).get("waterHeater") is True:
        lines.extend(_water_heater_lines(catalog, norms))
    if _design_state(room).get("waterInlet") is True:
        # Cold always comes in; hot too when a point takes it and no water heater makes it in the flat.
        hot = any(p.get("kind") == "hot" for p in points) and _design_state(room).get("waterHeater") is not True
        lines.extend(_water_inlet_lines(2 if hot else 1, catalog, norms))
    if rails:
        price = int(load_bathroom_extras_norms()["work_towel_rail_uzs"])
        lines.append(_make_line(
            label="Ish: sochiq quritgichni o'rnatish",
            formula=f"{len(rails)} dona × {price:,} so'm".replace(",", " "),
            qty=len(rails), unit="dona", price_uzs=price, category="santexnika",
        ))
    if electric_rails:
        lines.extend(_electric_rail_lines(electric_rails, catalog))
    if machines:
        lines.extend(_washer_socket_lines(len(machines), catalog))
    if dishwashers:
        lines.extend(_washer_socket_lines(len(dishwashers), catalog, "idish"))
    lines.extend(_screen_lines(_design_state(room), screen_baths, screen_showers, catalog))
    if points:
        lines.extend(_safety_lines(_is_bathroom(room), roles, catalog, norms, kitchen))
    return lines


def _rail_lines(label: str, rails: list[dict], shop: "Material | None", by_size: dict) -> list[ComputedLine]:
    """The rails themselves (2026-11-15): a shop product (the user's pick, else the cheapest tagged)
    prices them all in one line, whatever their size; with none, one line per size at its norm."""
    from app.services.towel_rail import RAIL_SIZES, rail_size

    if shop is not None and str(getattr(shop, "unit", "")) == "dona" and int(shop.price_uzs) > 0:
        return [_piece_line(label, shop, 0, "santexnika", qty=len(rails))]
    counts: dict[str, int] = {}
    for r in rails:
        counts[rail_size(r)] = counts.get(rail_size(r), 0) + 1
    return [
        _piece_line("{} ({}×{})".format(label, *(int(v) // 10 for v in size.split("x"))), None, int(by_size[size]), "santexnika", qty=counts[size])
        for size in RAIL_SIZES if size in counts
    ]


def _electric_rail_lines(rails: list[dict], catalog: dict) -> list[ComputedLine]:
    """The electric towel rails (2026-11-14): the rails (the user's pick or a shop's under
    "sochiq_quritgich_el", else each size's norm, 2026-11-15), a moisture-proof IP44 socket for it ("rozetka_ip44"), a short cable to the nearest
    socket circuit (the shop's "kabel" per metre, else the default price) and the work."""
    from app.services.bathroom_extras import load_bathroom_extras_norms

    e = load_bathroom_extras_norms()
    n = len(rails)
    cable = catalog.get("kabel")
    shop_price = _price_per(cable, "m")
    per_m = shop_price or ELEC_CABLE_PRICE_UZS
    metres = n * int(e["el_rail_cable_m"])
    work = int(e["work_el_towel_rail_uzs"])
    fmt = lambda v: f"{v:,}".replace(",", " ")  # noqa: E731
    return [
        *_rail_lines("Elektr sochiq quritgich", rails, catalog.get("sochiq_quritgich_el"), e["el_towel_rail_uzs_by_size"]),
        _piece_line("Namga chidamli rozetka (IP44)", catalog.get("rozetka_ip44"), int(e["socket_ip44_uzs"]), "santexnika", qty=n),
        _make_line(label="Elektr kabel (sochiq quritgich)", formula=f"{metres} m × {fmt(per_m)} so'm", qty=metres, unit="m",
                   price_uzs=per_m, category="santexnika", is_approximate=True, **(_shop(cable) if shop_price else {})),
        _make_line(label="Ish: elektr sochiq quritgichni o'rnatish", formula=f"{n} dona × {fmt(work)} so'm", qty=n, unit="dona",
                   price_uzs=work, category="santexnika"),
    ]


def _safety_lines(bathroom: bool, roles: dict[str, int], catalog: dict, norms: dict, kitchen: bool = False) -> list[ComputedLine]:
    """What every plumbing renovation has but the estimate lacked (2026-11-16), in a room with plumbing
    points: an RCD for the wet zone, the pressure test of the pipes before they are closed up, and
    sanitary silicone (a tube per two fixtures, at least one); in a bathroom also the equipotential
    bonding (box, cable, work) and a tile-in revision hatch for the riser shaft."""
    n = norms["safety"]
    fmt = lambda v: f"{v:,}".replace(",", " ")  # noqa: E731
    out = [_piece_line("UZO (difavtomat 30 mA)", catalog.get("uzo"), int(n["uzo_uzs"]), "santexnika")]
    if bathroom:
        kit, bond = int(n["bonding_kit_uzs"]), int(n["work_bonding_uzs"])
        out += [
            _make_line(label="Potensiallarni tenglash qutisi (KUP) va kabel", formula=f"1 komplekt × {fmt(kit)} so'm", qty=1, unit="komplekt",
                       price_uzs=kit, category="santexnika", is_approximate=True, warning=EXTRAS_NORM_NOTE),
            _make_line(label="Ish: potensiallarni tenglash", formula=f"1 komplekt × {fmt(bond)} so'm", qty=1, unit="komplekt",
                       price_uzs=bond, category="santexnika"),
        ]
    test = int(n["work_pressure_test_uzs"])
    out.append(_make_line(label="Ish: quvurlarni bosim bilan sinash (opressovka)", formula=f"1 komplekt × {fmt(test)} so'm", qty=1,
                          unit="komplekt", price_uzs=test, category="santexnika"))
    if bathroom:
        hatch_work = int(n["work_hatch_uzs"])
        out += [
            _piece_line("Revizion lyuk (plitka ostiga)", catalog.get("lyuk"), int(n["hatch_uzs"]), "santexnika"),
            _make_line(label="Ish: revizion lyuk o'rnatish", formula=f"1 dona × {fmt(hatch_work)} so'm", qty=1, unit="dona",
                       price_uzs=hatch_work, category="santexnika"),
        ]
    parts = [(role, roles[role]) for role in ("bathtub", "shower", "sink", "toilet", "bidet") if roles.get(role)]
    fixtures = sum(c for _, c in parts)
    per = int(n["fixtures_per_silicone"])
    tubes = max(1, math.ceil(fixtures / per))
    why = (" + ".join(f"{c} {_work_names(kitchen)[r]}" for r, c in parts) + f" = {fixtures} ÷ {per} →") if parts else None
    line = _piece_line("Sanitariya silikoni", catalog.get("silikon"), int(n["silicone_uzs"]), "santexnika", qty=tubes, why=why)
    if why:
        line.formula = line.formula.replace(f"{why} = ", f"{why} ", 1)
    out.append(line)
    return out


# What stands on the floor for good, so no heating mat goes under it (2026-11-18): plumbing on the
# floor and the furniture with no legs. A sink hangs on the wall; a chair or table stands on legs.
_FIXED_ON_FLOOR = ("bathtub", "shower", "toilet", "bidet", "wardrobe", "shelf", "tv_unit")


def _fixed_footprint_m2(room: "Room", catalog: dict, default_cm: dict[str, tuple[float, float]]) -> float:
    """The floor under the pieces in _FIXED_ON_FLOOR: each one's shop footprint (× its scale), a usual
    one of its kind when it has none; a piece of furniture with no footprint takes nothing."""
    from app.services.ai_designer import infer_role

    usual = {**_WET_FOOTPRINT_CM, **default_cm}
    total = 0.0
    for item in (room.state or {}).get("furniture") or []:
        fid = item.get("furniture_id") if isinstance(item, dict) and owned_status(item) not in _GONE else None
        if not fid:
            continue
        row = catalog.get(furniture_catalog_key(fid))
        if row is not None and not getattr(row, "is_active", False):
            row = None
        name = (getattr(row, "name_uz", None) if row is not None else None) or item.get("name") or fid
        role = infer_role(getattr(row, "category", None) if row is not None else None, str(name))
        if role not in _FIXED_ON_FLOOR:
            continue
        w_cm, d_cm = usual.get(role, (0, 0))
        w = _float(getattr(row, "footprint_w", None)) or w_cm
        d = _float(getattr(row, "footprint_d", None)) or d_cm
        k = _float(item.get("scaleOverride")) or 1
        total += w / 100 * k * d / 100 * k
    return total


def _heated_floor_lines(room: "Room", catalog: dict, floor_already_done: bool = False) -> list[ComputedLine]:
    """An electric heated floor (2026-11-18), when the user ticked it, in a bathroom or a kitchen whose
    floor is still to be laid: a mat on the free floor (the floor less what stands on it for good),
    the whole mats it comes in at most that size; its thermostat, the sensor's conduit, a breaker,
    the cable to the panel and the work. Nothing when the free floor is under the smallest mat."""
    from app.services.bathroom_extras import load_bathroom_extras_norms

    if _design_state(room).get("heatedFloor") is not True:
        return []
    if not (_is_bathroom(room) or _is_kitchen(room)) or floor_already_done:
        return []
    n = load_bathroom_extras_norms()["heated_floor"]
    floor = _floor_covering_area_m2(room)
    usual = {r: (float(n[f"{r}_w_cm"]), float(n[f"{r}_d_cm"])) for r in ("toilet", "bidet")}
    taken = _fixed_footprint_m2(room, catalog, usual)
    free = max(0.0, floor - taken)
    step = float(n["mat_step_m2"])
    mat_m2 = round(math.floor(free / step + 1e-9) * step, 2)
    if mat_m2 < float(n["mat_min_m2"]):
        return []
    fmt = lambda v: f"{int(v):,}".replace(",", " ")  # noqa: E731
    text = f"{floor:.2f} m² − {taken:.2f} m² (jihozlar ostida) = {free:.2f} m² → {mat_m2:g} m²" if taken > 0 \
        else f"{floor:.2f} m² → {mat_m2:g} m²"
    shop = catalog.get("issiq_pol")
    shop_price = _price_per(shop, "m2")
    cable = catalog.get("kabel")
    cable_price = _price_per(cable, "m")
    per_m = cable_price or ELEC_CABLE_PRICE_UZS
    metres = int(n["cable_m"])
    kit, breaker = int(n["kit_uzs"]), int(n["breaker_uzs"])
    work_mat, work_thermo = int(n["work_mat_m2_uzs"]), int(n["work_thermostat_uzs"])
    cat = "issiq_pol"
    return [
        _make_line(label=f"Issiq pol mati (elektr): {shop.name_uz}" if shop_price else "Issiq pol mati (elektr)",
                   formula=text, qty=mat_m2, unit="m²", price_uzs=shop_price or int(n["mat_m2_uzs"]), category=cat,
                   is_approximate=not shop_price, warning=None if shop_price else EXTRAS_NORM_NOTE, **(_shop(shop) if shop_price else {})),
        _piece_line("Issiq pol termoregulyatori", catalog.get("termoregulyator"), int(n["thermostat_uzs"]), cat),
        _make_line(label="Gofra quvur va datchik (issiq pol)", formula=f"1 komplekt × {fmt(kit)} so'm", qty=1, unit="komplekt",
                   price_uzs=kit, category=cat, is_approximate=True, warning=EXTRAS_NORM_NOTE),
        _make_line(label="Avtomat 16 A (issiq pol)", formula=f"1 dona × {fmt(breaker)} so'm", qty=1, unit="dona",
                   price_uzs=breaker, category=cat, is_approximate=True, warning=EXTRAS_NORM_NOTE),
        _make_line(label="Elektr kabel (issiq pol)", formula=f"{metres} m × {fmt(per_m)} so'm", qty=metres, unit="m",
                   price_uzs=per_m, category=cat, is_approximate=True, **(_shop(cable) if cable_price else {})),
        _make_line(label="Ish: issiq pol matini yotqizish", formula=f"{mat_m2:g} m² × {fmt(work_mat)} so'm", qty=mat_m2, unit="m²",
                   price_uzs=work_mat, category=cat),
        _make_line(label="Ish: termoregulyatorni o'rnatish", formula=f"1 dona × {fmt(work_thermo)} so'm", qty=1, unit="dona",
                   price_uzs=work_thermo, category=cat),
    ]


def _collector_lines(collectors: dict, catalog: dict, norms: dict) -> list[ComputedLine]:
    """The collector scheme's collectors (2026-11-18): one per water kind, its body and an outlet (with its
    valve) per point it feeds, or a shop's tagged collector; and the work of fitting each."""
    n = plumbing_prices(catalog, norms)["collector"]
    fmt = lambda v: f"{v:,}".replace(",", " ")  # noqa: E731
    out: list[ComputedLine] = []
    shop = catalog.get("kollektor")  # for the label and the shop's fields; the price is n["shop_uzs"]
    priced = n["shop_uzs"] is not None
    for kind, word in (("cold", "sovuq"), ("hot", "issiq")):
        outlets = int(collectors.get(kind) or 0)
        if not outlets:
            continue
        label = f"Kollektor ({word} suv)"
        if priced:
            out.append(_make_line(label=f"{label}: {shop.name_uz}", formula=f"1 dona × {fmt(n['shop_uzs'])} so'm ({outlets} chiqish kerak)",
                                  qty=1, unit="dona", price_uzs=n["shop_uzs"], category="santexnika", **_shop(shop)))
            continue
        base, each = n["base_uzs"], n["outlet_uzs"]
        price = base + outlets * each
        out.append(_make_line(label=label, formula=f"{fmt(base)} so'm + {outlets} chiqish × {fmt(each)} so'm = {fmt(price)} so'm",
                              qty=1, unit="dona", price_uzs=price, category="santexnika", is_approximate=True, warning=PLUMBING_NORM_WARNING))
    if out:
        work = n["work_uzs"]
        out.append(_make_line(label="Ish: kollektorni yig'ish", formula=f"{len(out)} dona × {fmt(work)} so'm", qty=len(out), unit="dona",
                              price_uzs=work, category="santexnika"))
    return out


def _screen_lines(ds: dict, baths: int, showers: int, catalog: dict) -> list[ComputedLine]:
    """A bath's and a shower's screen (2026-11-18), the user's pick: an 80 cm glass panel on each bath, a
    glass wall on each shower that is not a cabin or a panel (``showers`` counts only those), or a curtain
    with its rod on each, with their fitting. Nothing unless picked, or with no such fixture."""
    from app.services.bathroom_extras import load_bathroom_extras_norms

    n = load_bathroom_extras_norms()["screens"]
    fmt = lambda v: f"{v:,}".replace(",", " ")  # noqa: E731
    bath, shower = ds.get("bathScreen"), ds.get("showerScreen")
    out: list[ComputedLine] = []
    for pick, count, label, key, price, work_label, work in (
        (bath, baths, "Vanna shtorkasi (shisha)", "shtorka_vanna", "bath_glass_uzs", "Ish: vanna shtorkasini o'rnatish", "work_bath_glass_uzs"),
        (shower, showers, "Dush to'sig'i (shisha)", "dush_shisha", "shower_glass_uzs", "Ish: dush shishasini o'rnatish", "work_shower_glass_uzs"),
    ):
        if pick == "glass" and count:
            w = int(n[work])
            out += [_piece_line(label, catalog.get(key), int(n[price]), "santexnika", qty=count),
                    _make_line(label=work_label, formula=f"{count} dona × {fmt(w)} so'm", qty=count, unit="dona", price_uzs=w, category="santexnika")]
    parts = [(c, word) for pick, c, word in ((bath, baths, "vanna"), (shower, showers, "dush")) if pick == "curtain" and c]
    if parts:
        total = sum(c for c, _ in parts)
        why = " + ".join(f"{c} {word}" for c, word in parts) + f" = {total}" if len(parts) > 1 else None
        line = _piece_line("Parda va tayoqcha (vanna, dush)", catalog.get("parda_hammom"), int(n["curtain_uzs"]), "santexnika", qty=total, why=why)
        if why:
            line.formula = line.formula.replace(f"{why} = {total} dona", f"{why} dona", 1)
        w = int(n["work_curtain_uzs"])
        out += [line, _make_line(label="Ish: parda tayoqchasini o'rnatish", formula=f"{total} dona × {fmt(w)} so'm", qty=total, unit="dona",
                                 price_uzs=w, category="santexnika")]
    return out


_SOCKET_LABELS = {
    "kir": ("Kir yuvish mashinasi rozetkasi (IP44)", "Elektr kabel (kir yuvish mashinasi)", "Ish: kir yuvish mashinasi rozetkasini o'rnatish"),
    "idish": ("Idish yuvish mashinasi rozetkasi (IP44)", "Elektr kabel (idish yuvish mashinasi)", "Ish: idish yuvish mashinasi rozetkasini o'rnatish"),
}


def _washer_socket_lines(n: int, catalog: dict, machine: str = "kir") -> list[ComputedLine]:
    """``n`` washing machines' sockets (2026-11-14): a moisture-proof IP44 socket each (a shop's under
    "rozetka_ip44", else the norm), a short cable to the nearest socket circuit (the shop's "kabel" per
    metre, else the default price) and the work. Always with the machine: no switch."""
    from app.services.bathroom_extras import load_bathroom_extras_norms

    e = load_bathroom_extras_norms()
    cable = catalog.get("kabel")
    shop_price = _price_per(cable, "m")
    per_m = shop_price or ELEC_CABLE_PRICE_UZS
    metres = n * int(e["washer_cable_m"])
    work = int(e["work_washer_socket_uzs"])
    fmt = lambda v: f"{v:,}".replace(",", " ")  # noqa: E731
    socket, cable_label, work_label = _SOCKET_LABELS[machine]  # a dishwasher's (2026-11-16) by the same norms
    return [
        _piece_line(socket, catalog.get("rozetka_ip44"), int(e["socket_ip44_uzs"]),
                    "santexnika", qty=n, why=f"{n} mashina"),
        _make_line(label=cable_label, formula=f"{metres} m × {fmt(per_m)} so'm", qty=metres, unit="m",
                   price_uzs=per_m, category="santexnika", is_approximate=True, **(_shop(cable) if shop_price else {})),
        _make_line(label=work_label, formula=f"{n} dona × {fmt(work)} so'm", qty=n,
                   unit="dona", price_uzs=work, category="santexnika"),
    ]


def _shower_zones(state: dict, catalog: dict, names: dict[str, str]) -> list[tuple[float, float]]:
    """Each placed shower's zone (w, d) in metres, as the studio's lib/floorDrain showerZones."""
    from app.services.floor_drain import shower_zone_size

    out = []
    for item in state.get("furniture") or []:
        fid = item.get("furniture_id") if isinstance(item, dict) and not is_owned(item) else None
        if not fid:
            continue
        row = catalog.get(furniture_catalog_key(fid))
        if row is not None and not getattr(row, "is_active", False):
            row = None
        if _fixture_role(fid, row, names) != "shower":
            continue
        out.append(shower_zone_size(getattr(row, "footprint_w", None), getattr(row, "footprint_d", None), item.get("scaleOverride")))
    return out


def _shower_slope_lines(zones: list[tuple[float, float]], catalog: dict, norms: dict) -> list[ComputedLine]:
    """Sloping each tray-less shower's zone to its floor drain (2026-11-14): the screed mix by the
    bag (a shop's under "styajka", else the norm) and the work by the m²."""
    from app.services.floor_drain import shower_zones_area_m2

    if not zones:
        return []
    n = norms["floor_slope"]
    area = shower_zones_area_m2(zones)
    kg = area * float(n["mix_kg_m2"])
    shop = catalog.get("styajka")
    # The shop's own bag size when it says one (2026-12-14), else a piece priced at the norm's bag.
    bag = _bag_from_shop(shop)
    bag_kg = bag[0] if bag else float(n["bag_kg"])
    bags = max(1, math.ceil(round(kg / bag_kg, 6)))
    priced = shop is not None and (bag is not None or str(getattr(shop, "unit", "")) == "dona") and int(shop.price_uzs) > 0
    bag_price = int(shop.price_uzs) if priced else int(n["bag_uzs"])
    work = int(n["work_m2_uzs"])
    fmt = lambda v: f"{v:,}".replace(",", " ")  # noqa: E731
    sides = (f"{zones[0][0]:.2f} m × {zones[0][1]:.2f} m" if len(zones) == 1
             else " + ".join(f"{w * d:.2f}" for w, d in zones))
    return [
        _make_line(
            label="Qiyalik styajkasi aralashmasi: " + shop.name_uz if priced else "Qiyalik styajkasi aralashmasi",
            formula=f"{area:.2f} m² × {n['mix_kg_m2']:g} kg = {kg:.1f} kg ÷ {bag_kg:g} kg → {bags} qop",
            qty=bags, unit="qop", price_uzs=bag_price, category="santexnika",
            is_approximate=not priced, warning=None if priced else EXTRAS_NORM_NOTE, **(_shop(shop) if priced else {}),
        ),
        _make_line(
            label="Ish: dush zonasini trapga qiyalatish",
            formula=f"{sides} = {area:.2f} m² × {fmt(work)} so'm",
            qty=area, unit="m²", price_uzs=work, category="santexnika",
        ),
    ]


def _piece_line(label: str, shop: "Material | None", norm_uzs: int, category: str, qty: int = 1, why: str | None = None) -> ComputedLine:
    """Something bought by the piece: the shop's tagged product (sold by the piece), else the norm
    price, marked approximate. ``why`` opens the formula with what the count is made of."""
    priced = shop is not None and str(getattr(shop, "unit", "")) == "dona" and int(shop.price_uzs) > 0
    price = int(shop.price_uzs) if priced else int(norm_uzs)
    return _make_line(
        label=f"{label}: {shop.name_uz}" if priced else label,
        formula=(f"{why} = " if why else "") + f"{qty} dona × {price:,} so'm".replace(",", " "),
        qty=qty, unit="dona", price_uzs=price, category=category,
        is_approximate=not priced, warning=None if priced else EXTRAS_NORM_NOTE,
        **(_shop(shop) if priced else {}),
    )


def _chase_lines(pipes: dict, norms: dict, water_trunk_in_floor: bool = False) -> list[ComputedLine]:
    """Chasing the walls for the new pipes (2026-11-13), when they run in the wall (``pipesInWall``,
    on unless exactly false): the water trunk and its branches, and the Ø50 drain's branches. The
    drain trunk and the Ø110 way run in the floor. Making the chase good again is in the price.
    A water trunk in the floor (``water_trunk_in_floor``) is not chased: only the branches are."""
    price = plumbing_prices({}, norms)["chase_m_uzs"]
    water, drain = pipes["water_20"], pipes["drain_50"]
    out: list[ComputedLine] = []
    w_mm = water["branchMm"] if water_trunk_in_floor else water["trunkMm"] + water["branchMm"]
    if w_mm > 0:
        p = int(price["water_20"])
        formula = (f"Tik bo'laklar {w_mm / 1000:.2f} m × {p:,} so'm" if water_trunk_in_floor else
                   f"Magistral {water['trunkMm'] / 1000:.2f} m + tik bo'laklar {water['branchMm'] / 1000:.2f} m"
                   f" = {w_mm / 1000:.2f} m × {p:,} so'm")
        out.append(_make_line(
            label="Ish: shtroba (suv quvuri)",
            formula=formula.replace(",", " "),
            qty=_round2(w_mm / 1000), unit="m", price_uzs=p, category="santexnika",
        ))
    if drain["branchMm"] > 0:
        p = int(price["drain_50"])
        out.append(_make_line(
            label="Ish: shtroba (kanalizatsiya Ø50)",
            formula=f"Tik bo'laklar {drain['branchMm'] / 1000:.2f} m × {p:,} so'm".replace(",", " "),
            qty=_round2(drain["branchMm"] / 1000), unit="m", price_uzs=p, category="santexnika",
        ))
    return out


def _owned_plumbing_removals(room: "Room", catalog: dict) -> dict[str, int]:
    """{role: count} of the room's own plumbing fixtures (a scan's) that are replaced or removed: the
    furniture entries with a plumbing role, and the kitchen sinks among the washers (role "sink")."""
    from app.services.washer import is_kitchen_sink

    state: dict = room.state or {}
    out: dict[str, int] = {}
    for item in state.get("furniture") or []:
        if owned_status(item) not in ("replaced", "removed") or not item.get("furniture_id"):
            continue
        fid = item["furniture_id"]
        row = catalog.get(furniture_catalog_key(fid))
        if row is not None and not getattr(row, "is_active", False):
            row = None
        role = _fixture_role(fid, row, {fid: str(item["name"])} if item.get("name") else {})
        if role is not None:
            out[role] = out.get(role, 0) + 1
    for m in state.get("washers") or []:
        if owned_status(m) in ("replaced", "removed") and is_kitchen_sink(m):
            out["sink"] = out.get("sink", 0) + 1
    return out


def _owned_fixture_removal_lines(roles: dict[str, int], norms: dict, kitchen: bool) -> list[ComputedLine]:
    """«Ish: eski unitazni olib chiqib tashlash»: one line per role, at the fixture-demolition norm."""
    out = []
    for role in PLUMBING_ROLES:
        if not roles.get(role):
            continue
        price = int(norms["work_demolition_fixture_uzs"][role])
        out.append(_make_line(
            label=f"Ish: eski {_work_names(kitchen)[role]}ni olib chiqib tashlash",
            formula=f"{roles[role]} dona × {price:,} so'm".replace(",", " "),
            qty=roles[role], unit="dona", price_uzs=price, category="santexnika",
        ))
    return out


def _owned_work_lines(room: "Room", catalog: "dict | None" = None) -> list[ComputedLine]:
    """Work on what the room already held (room scan): carrying out the pieces that are replaced or
    removed (plumbing fixtures are priced in _plumbing_lines instead), and moving out and back the
    pieces that stay, once per room, when the user explicitly picked a finish."""
    catalog = catalog or {}
    state: dict = room.state or {}
    removal: dict[str, int] = {}
    staying = 0
    for item in state.get("furniture") or []:
        status = owned_status(item)
        if status is None or not item.get("furniture_id"):
            continue
        fid = item["furniture_id"]
        row = catalog.get(furniture_catalog_key(fid))
        if row is not None and not getattr(row, "is_active", False):
            row = None
        if _fixture_role(fid, row, {fid: str(item["name"])} if item.get("name") else {}) is not None:
            continue  # a plumbing fixture: its own rules
        if status == "stays":
            staying += 1
            continue
        label = (getattr(row, "name_uz", None) if row is not None else None) or item.get("name") or fid
        removal[str(label)] = removal.get(str(label), 0) + 1
    from app.services.washer import is_dishwasher, is_kitchen_sink

    for m in state.get("washers") or []:
        if owned_status(m) in ("replaced", "removed") and not is_kitchen_sink(m):
            label = "Idish yuvish mashinasi" if is_dishwasher(m) else "Kir yuvish mashinasi"
            removal[label] = removal.get(label, 0) + 1
    lines: list[ComputedLine | None] = [
        _finish_work_line(f"Ish: olib chiqib tashlash — {label}", n, "dona", "work_remove_item_uzs", "demontaj", file="extra_works")
        for label, n in removal.items()
    ]
    if staying and explicit_finish_picked(room):
        lines.append(_finish_work_line("Ish: mebelni chiqarish va qaytarish", staying, "dona",
                                       "work_move_furniture_uzs", "demontaj", file="extra_works"))
    return [ln for ln in lines if ln is not None]


def _demolition_lines(roles: dict[str, int], norms: dict, kitchen: bool = False) -> list[ComputedLine]:
    """Taking the old plumbing out (2026-11-13), when the user switched it on (``plumbingDemolition``
    exactly true): as many old fixtures as the room has new ones, each at its kind's price, and the
    old pipes once."""
    prices = norms["work_demolition_fixture_uzs"]
    parts = [(role, roles[role], int(prices[role])) for role in ("bathtub", "shower", "sink", "toilet", "bidet") if roles.get(role)]
    total = sum(n * p for _, n, p in parts)
    pipes = int(norms["work_demolition_pipes_uzs"])
    fmt = lambda v: f"{v:,}".replace(",", " ")  # noqa: E731
    return [
        _make_line(
            label="Ish: eski santexnikani demontaj qilish",
            formula=" + ".join(f"{n} {_work_names(kitchen)[r]} × {fmt(p)}" for r, n, p in parts) + f" = {fmt(total)} so'm",
            qty=1, unit="komplekt", price_uzs=total, category="santexnika",
        ),
        _make_line(
            label="Ish: eski quvurlarni demontaj qilish", formula=f"1 komplekt × {fmt(pipes)} so'm",
            qty=1, unit="komplekt", price_uzs=pipes, category="santexnika",
        ),
    ]


def _water_heater_lines(catalog: dict, norms: dict) -> list[ComputedLine]:
    """A water heater (2026-11-13), when the user switched it on (``waterHeater`` exactly true): the
    heater (a shop's under "boyler", else the norm), its connection kit (a safety valve and two hoses),
    a cable to the nearest socket circuit, and the work. It stands by the riser: the pipes are as before."""
    n = norms["water_heater"]
    cable = catalog.get("kabel")
    shop_price = _price_per(cable, "m")
    per_m = shop_price or ELEC_CABLE_PRICE_UZS
    metres = int(n["cable_m"])
    kit, work = int(n["kit_uzs"]), int(n["work_uzs"])
    fmt = lambda v: f"{v:,}".replace(",", " ")  # noqa: E731
    return [
        _piece_line("Suv isitgich (boyler)", catalog.get("boyler"), int(n["heater_uzs"]), "santexnika"),
        _make_line(label="Boyler ulash to'plami", formula=f"1 komplekt × {fmt(kit)} so'm", qty=1, unit="komplekt",
                   price_uzs=kit, category="santexnika", is_approximate=True, warning=EXTRAS_NORM_NOTE),
        _make_line(label="Elektr kabel (boyler)", formula=f"{metres} m × {fmt(per_m)} so'm", qty=metres, unit="m",
                   price_uzs=per_m, category="santexnika", is_approximate=True, **(_shop(cable) if shop_price else {})),
        _make_line(label="Ish: boyler o'rnatish", formula=f"1 dona × {fmt(work)} so'm", qty=1, unit="dona",
                   price_uzs=work, category="santexnika"),
    ]


def _frame_box_lines(frames: int, catalog: dict, norms: dict) -> list[ComputedLine]:
    """The drywall box closing in each wall-hung toilet's frame (2026-11-14): one moisture-resistant
    sheet (a shop's under "gipsokarton_nam", else the norm), its profile (the shop's "profil" by the
    metre, else the ceiling's profile price) and the work. A frame is never left open: no switch."""
    n = norms["frame_box"]
    why = f"{frames} unitaz"
    metres = frames * int(n["profile_m"])
    profile = catalog.get("profil")
    per_m = _price_per(profile, "m")
    work = int(n["work_uzs"])
    return [
        _piece_line("Namga chidamli gipsokarton (quti)", catalog.get("gipsokarton_nam"), int(norms["part_uzs"]["gipsokarton_nam"]),
                    "santexnika", frames, why),
        _make_line(
            label=f"Quti profili (karkas): {profile.name_uz}" if per_m else "Quti profili (karkas)",
            formula=f"{why} × {int(n['profile_m'])} m = {metres} m", qty=metres, unit="m",
            price_uzs=per_m or PROFILE_PRICE_PER_M_UZS, category="santexnika",
            is_approximate=not per_m, warning=None if per_m else EXTRAS_NORM_NOTE, **(_shop(profile) if per_m else {}),
        ),
        _make_line(
            label="Ish: gipsokarton quti yig'ish",
            formula=f"{why} = {frames} dona × {work:,} so'm".replace(",", " "),
            qty=frames, unit="dona", price_uzs=work, category="santexnika",
        ),
    ]


WATER_INLET_PARTS = (
    ("hisoblagich_suv", "Suv hisoblagichi"), ("filtr_suv", "Dag'al filtr"),
    ("reduktor", "Bosim reduktori"), ("klapan_teskari", "Teskari klapan"),
)


def _water_inlet_lines(inlets: int, catalog: dict, norms: dict) -> list[ComputedLine]:
    """The water inlet unit (2026-11-14), when the user switched it on (``waterInlet`` exactly true):
    on each of ``inlets`` incoming lines a meter, a coarse filter, a pressure reducer and a check
    valve (a shop's under the part's key, else the norm), and the work of putting it together. The
    shut-off valve is already the scheme's "Sharli kran Ø20"."""
    why = f"{inlets} liniya"
    out = [_piece_line(label, catalog.get(key), int(norms["part_uzs"][key]), "santexnika", inlets, why)
           for key, label in WATER_INLET_PARTS]
    price = int(norms["work_water_inlet_uzs"])
    out.append(_make_line(
        label="Ish: suv kirish uzelini yig'ish",
        formula=f"{why} = {inlets} dona × {price:,} so'm".replace(",", " "),
        qty=inlets, unit="dona", price_uzs=price, category="santexnika",
    ))
    return out


def _part_kind(role: str, name: str, kitchen: bool) -> str:
    """The FIXTURE_PARTS entry a fixture of ``role`` named ``name`` takes."""
    if role == "sink" and kitchen:
        return "kitchen_sink"
    if role == "shower" and _OWN_MIXER.search(name):
        return "shower_own_mixer"
    if role == "toilet" and _WALL_HUNG.search(name):
        return "toilet_wall_hung"
    return role


def _fixture_part_lines(part_kinds: dict[str, int], catalog: dict, norms: dict, floor_drain: bool = False) -> list[ComputedLine]:
    """Each fixture's own mixer, trap and hoses (2026-11-13), one line per part, by the piece: a shop
    product tagged with the part's key, else the norm (approximate). A part none needs is not listed."""
    need: dict[str, int] = {}
    why: dict[str, dict[str, int]] = {}
    for kind in FIXTURE_PARTS:  # in this order, so a formula reads the same however the room was built
        n = part_kinds.get(kind, 0)
        if not n:
            continue
        for key, per in FIXTURE_PARTS[kind]:
            need[key] = need.get(key, 0) + per * n
            words = why.setdefault(key, {})
            word = FIXTURE_PART_WORDS[kind]
            words[word] = words.get(word, 0) + n
    if floor_drain and need.get("sifon_dush"):
        # A shower with no tray (spec 2026-11-13): it drains through the floor, not a tray's trap.
        need["trap_pol"] = need.pop("sifon_dush")
        why["trap_pol"] = why.pop("sifon_dush")
    return [
        _piece_line(FIXTURE_PART_LABELS[key], catalog.get(key), int(norms["part_uzs"][key]), "santexnika",
                    qty=need[key], why=" + ".join(f"{n} {w}" for w, n in why[key].items()))
        for key in FIXTURE_PART_LABELS if need.get(key)
    ]


def fan_size(room: "Room", n: dict) -> tuple[int, str | None]:
    """The fan's size (Ø mm) for the room's air (2026-11-14): volume × ``fan_air_changes`` an hour;
    Ø100 up to 100 m³/h, Ø125 up to 180, else Ø150. With no floor area, Ø100 and no working."""
    area = _float(getattr(room, "floor_area", None))
    if area <= 0:
        return 100, None
    height = _float(getattr(room, "ceiling_h", None)) or 2.7
    volume = area * height
    changes = int(n["fan_air_changes"])
    air = volume * changes
    size = 100 if air <= 100 else 125 if air <= 180 else 150
    return size, f"{area:.2f} m² × {height:.2f} m = {volume:.1f} m³ × {changes} = {air:.0f} m³/soat → Ø{size}"


def _fan_line(room: "Room", shop: "Material | None", n: dict) -> ComputedLine:
    """The fan, named by its size; the shop's tagged fan prices it, else the size's norm."""
    size, why = fan_size(room, n)
    return _piece_line(f"Tortuvchi ventilyator Ø{size}", shop, int(n["fan_uzs_by_size"][str(size)]), "ventilyatsiya", why=why)


def _fan_lines(room: "Room", catalog: "dict | None", norms_map: "dict[str, Norm]") -> list[ComputedLine]:
    """A bathroom's extractor fan (spec 2026-11-10): the fan, a fixed length of cable to the nearest
    light circuit, and the work. In every bathroom unless the user switched it off (``ventFan`` is
    exactly False). Its own category, not "elektr": that one switches on the wiring notice."""
    if not _is_bathroom(room) or _design_state(room).get("ventFan") is False:
        return []
    from app.services.bathroom_extras import load_bathroom_extras_norms

    catalog = catalog or {}
    n = load_bathroom_extras_norms()
    cable = catalog.get("kabel")
    elec_norm = norms_map.get("elektr_kabel")
    params = elec_norm.params if elec_norm and elec_norm.params else {}
    shop_price = _price_per(cable, "m")
    per_m = shop_price or int(params.get("price_per_m_uzs", ELEC_CABLE_PRICE_UZS))
    metres = int(n["fan_cable_m"])
    work = int(n["work_fan_uzs"])
    return [
        _fan_line(room, catalog.get("ventilyator"), n),
        _make_line(
            label="Elektr kabel (ventilyator)", formula=f"{metres} m × {per_m:,} so'm".replace(",", " "),
            qty=metres, unit="m", price_uzs=per_m, category="ventilyatsiya",
            is_approximate=True, warning=FAN_CABLE_NOTE, **(_shop(cable) if shop_price else {}),
        ),
        _make_line(
            label="Ish: ventilyatorni o'rnatish", formula=f"1 dona × {work:,} so'm".replace(",", " "),
            qty=1, unit="dona", price_uzs=work, category="ventilyatsiya",
        ),
    ]


def _light_lines(room: "Room", catalog: "dict[str, Material] | None" = None) -> list[ComputedLine]:
    """One line per distinct placed light fixture kind (qty = how many placed).

    Reads room.state['lights'] — the array of PlacedLight entries the studio
    saves, each optionally carrying a `type` slug from LIGHT_TYPES. Mirrors
    _furniture_lines' pricing fallback chain, minus the per-item price
    snapshot (lights have no equivalent of furniture's user-uploaded models,
    so there's nothing to snapshot a price onto).

    _electrical_line already counts these same entries as wiring *points*;
    this is the fixture purchase price, a separate cost the electrical line
    never covered.
    """
    state: dict = room.state or {}
    placed: list = state.get("lights") or []
    if not placed:
        return []

    counts: dict[str, int] = {}
    for item in placed:
        # The room's own light, counted on its scan (2026-12-19): already there, never bought.
        if not isinstance(item, dict) or is_owned(item):
            continue
        light_type = item.get("type") or DEFAULT_LIGHT_TYPE
        counts[light_type] = counts.get(light_type, 0) + 1

    lines: list[ComputedLine] = []
    for light_type, qty in sorted(counts.items()):
        shop_mat = (catalog or {}).get(f"light:{light_type}")
        shop_price = int(shop_mat.price_uzs) if shop_mat is not None else None
        price = shop_price or LIGHT_CATALOG_PRICES_UZS.get(light_type)
        is_approximate = price is None
        if price is None:
            price = LIGHT_FALLBACK_PRICE_UZS
        label = shop_mat.name_uz if shop_price else LIGHT_TYPE_NAMES.get(light_type, light_type)
        lines.append(_make_line(
            label=f"Chiroq: {label}",
            formula=f"{qty} dona × {price:,} so'm".replace(",", " "),
            qty=qty,
            unit="dona",
            price_uzs=price,
            category="chiroq",
            is_approximate=is_approximate,
            warning=(
                "Narx taxminiy — bu chiroq turi uchun aniq narx bazada yo'q."
                if is_approximate else None
            ),
            **(_shop(shop_mat) if shop_price else {}),
        ))
    return lines


# The electrician's fitting of each placed light kind (2026-12-05), by group: the norm in
# bathroom_extras_norms.json "electrics" is work_light_<group>_uzs. A floor lamp is plugged into a
# socket, not fitted, so it has no group; a kind not listed here is fitted as a ceiling light.
_LIGHT_WORK_GROUP: dict[str, str] = {
    "pendant": "hanging", "chandelier": "hanging", "track": "hanging", "led_track": "hanging",
    "ceiling": "ceiling", "led_panel": "ceiling", "led_linear": "ceiling", "bra": "ceiling", "bath": "ceiling",
    "downlight": "spot", "spotlight": "spot", "ies": "spot",
}
_LIGHT_WORK_LABELS: tuple[tuple[str, str], ...] = (
    ("hanging", "Ish: qandil yoki osma chiroq o'rnatish"),
    ("ceiling", "Ish: shift chirog'ini o'rnatish"),
    ("spot", "Ish: spot chiroq o'rnatish"),
)
_NOT_FITTED_LIGHTS: frozenset[str] = frozenset({"floor_lamp"})
# A shop's lamp placed as a model (Furniture category "lampa", 2026-12-06), by where it hangs: a
# chandelier or pendant from the ceiling is fitted as the studio's own chandelier, a bra on a wall as
# its own bra. A floor or table lamp ("pol") is plugged in.
_LAMP_WORK_GROUP: dict[str, str] = {"shift": "hanging", "devor": "ceiling"}


def _light_work_lines(room: "Room", catalog: "dict | None" = None) -> list[ComputedLine]:
    """One «Ish: ...» line per light group with the count of its placed lights (room.state
    ['lights'], as _light_lines reads them), and of the shop's lamps placed as models (room.state
    ['furniture'] whose active catalog row is a "lampa", by its ``placement``). A lamp model is
    bought on its «Jihoz: ...» line (_furniture_lines), never on a «Chiroq: ...» one, so it is
    counted once; this is only its fitting. These are the lights' own fitting: «Ish: elektr
    nuqtalarini o'rnatish» counts only the wall devices, never a light."""
    groups: dict[str, int] = {}
    for item in (room.state or {}).get("lights") or []:
        if not isinstance(item, dict) or is_owned(item):  # the room's own: already fitted
            continue
        kind = item.get("type") or DEFAULT_LIGHT_TYPE
        if kind in _NOT_FITTED_LIGHTS:
            continue
        group = _LIGHT_WORK_GROUP.get(kind, "ceiling")
        groups[group] = groups.get(group, 0) + 1
    for item in (room.state or {}).get("furniture") or []:
        if not isinstance(item, dict) or not item.get("furniture_id"):
            continue
        row = (catalog or {}).get(furniture_catalog_key(str(item["furniture_id"])))
        if row is None or not getattr(row, "is_active", False) or getattr(row, "category", None) != "lampa":
            continue
        group = _LAMP_WORK_GROUP.get(str(getattr(row, "placement", None) or "pol"))
        if group:
            groups[group] = groups.get(group, 0) + 1
    lines = [
        _finish_work_line(label, groups[g], "dona", f"electrics.work_light_{g}_uzs", "chiroq", file="bathroom_extras")
        for g, label in _LIGHT_WORK_LABELS if groups.get(g)
    ]
    return [ln for ln in lines if ln is not None]


# The wall devices the studio places (frontend ElectricalType), in the order the estimate lists them:
# (type, label, the shop's smeta key, the norm in bathroom_extras_norms.json "electrics"). The air
# conditioner is not here: a split unit is bought and fitted by its own trade.
_ELECTRICAL_DEVICES: tuple[tuple[str, str, str, str], ...] = (
    ("socket1", "Rozetka (bitta)", "rozetka", "socket1_uzs"),
    ("socket2", "Rozetka (ikkitalik)", "rozetka_2", "socket2_uzs"),
    ("socket_media", "Media rozetka (TV, internet)", "rozetka_media", "socket_media_uzs"),
    ("socket_power", "Kuch rozetkasi (plita, 32 A)", "rozetka_kuch", "socket_power_uzs"),
    ("switch1", "Kalit (bitta)", "vyklyuchatel", "switch1_uzs"),
    ("switch2", "Kalit (ikkitalik)", "vyklyuchatel_2", "switch2_uzs"),
    ("panel", "Elektr qutisi (shchit)", "shchit", "panel_uzs"),
)


def _electrical_device_lines(room: "Room", catalog: "dict | None" = None) -> list[ComputedLine]:
    """The placed wall devices themselves (2026-11-18), in every room: one line per type with its
    count (a shop's product under the type's key, else the norm, marked approximate), and the work
    of fitting them by the point; the panel's fitting is a bigger job and a line of its own. A
    cooker outlet runs on its own 32 A line: a breaker in the panel each and a 3×6 mm² cable to it
    (a shop's "kabel_kuch" per metre, else the norm). _electrical_line still prices the ordinary
    cable; before this the devices were never priced at all."""
    from app.services.bathroom_extras import load_bathroom_extras_norms

    catalog = catalog or {}
    placed = (room.state or {}).get("electricals") or []
    counts: dict[str, int] = {}
    for item in placed:
        if isinstance(item, dict) and isinstance(item.get("type"), str):
            counts[item["type"]] = counts.get(item["type"], 0) + 1
    n = load_bathroom_extras_norms()["electrics"]
    fmt = lambda v: f"{v:,}".replace(",", " ")  # noqa: E731
    lines: list[ComputedLine] = []
    for kind, label, key, norm in _ELECTRICAL_DEVICES:
        if counts.get(kind):
            lines.append(_piece_line(label, catalog.get(key), int(n[norm]), "elektr", qty=counts[kind]))

    power = counts.get("socket_power", 0)
    if power:
        lines.append(_piece_line("Avtomat 32 A (plita liniyasi)", catalog.get("avtomat_32"), int(n["breaker_32_uzs"]),
                                 "elektr", qty=power))
        cable = catalog.get("kabel_kuch")
        shop_price = _price_per(cable, "m")
        per_m = shop_price or int(n["power_cable_m_uzs"])
        run = int(n["power_cable_m"])
        lines.append(_make_line(
            label="Elektr kabel 3×6 mm² (plita liniyasi)",
            formula=f"{power} dona × {run} m = {power * run} m × {fmt(per_m)} so'm",
            qty=power * run, unit="m", price_uzs=per_m, category="elektr", is_approximate=True,
            **(_shop(cable) if shop_price else {}),
        ))

    points = sum(counts.get(kind, 0) for kind, *_ in _ELECTRICAL_DEVICES if kind != "panel")
    if points:
        work = int(n["work_point_uzs"])
        lines.append(_make_line(label="Ish: elektr nuqtalarini o'rnatish", formula=f"{points} nuqta × {fmt(work)} so'm",
                                qty=points, unit="dona", price_uzs=work, category="elektr"))
    if counts.get("panel"):
        work = int(n["work_panel_uzs"])
        lines.append(_make_line(label="Ish: elektr qutisini o'rnatish", formula=f"{counts['panel']} dona × {fmt(work)} so'm",
                                qty=counts["panel"], unit="dona", price_uzs=work, category="elektr"))
    return lines


def _electrical_line(
    room: "Room",
    norms_map: "dict[str, Norm]",
    wiring_meters: float | None = None,
    cable: "Material | None" = None,
) -> ComputedLine | None:
    """Electrical cable estimate.

    Prefers *wiring_meters* — the real cable run measured off the placed
    layout and stored on ``room_electrical.wiring_meters``. Falls back to
    counting placed points
    from room.state (keys: 'electricals' and 'lights', saved by StudioPage)
    and multiplying by an average per-point run. With neither there is no
    cable to buy and no line (None): the old guess of 8 points billed
    cable for points nobody placed (phone QA 2026-12 K11).

    The callers hand ``wiring_meters`` in rather than reading it off the
    ORM here on purpose: this module is sync and pure, and a lazy-loaded
    relationship inside it raises MissingGreenlet under the async session.
    """
    elec_norm = norms_map.get("elektr_kabel")
    elec_params = elec_norm.params if elec_norm and elec_norm.params else {}
    avg_run_m = float(elec_params.get("avg_run_m", ELEC_AVG_RUN_M))
    slack = float(elec_params.get("slack", ELEC_SLACK))
    price_per_m = int(elec_params.get("price_per_m_uzs", ELEC_CABLE_PRICE_UZS))
    # The shop's cable (per metre, or a coil of known length) beats the norm's default price.
    shop_price = _price_per(cable, "m")
    shop = _shop(cable) if shop_price else {}
    if shop_price:
        price_per_m = shop_price

    norm_warning_suffix = (
        f" {APPROXIMATE_NORM_NOTE}" if elec_norm is None else ""
    )

    # A measured plan beats any per-point average: use it verbatim. A stored
    # run is a measurement of the routed cable WITH its reserve already in it,
    # so the `slack` factor must NOT be applied again here — that would bill
    # the same reserve twice. Cable is bought by the whole metre, so the
    # measured run is rounded up exactly like the estimate is.
    measured_m = _float(wiring_meters)
    if measured_m > 0:
        cable_m = math.ceil(measured_m)
        return _make_line(
            label="Elektr kabel",
            formula=(
                f"Joylashtirilgan sxema bo'yicha o'lchangan "
                f"({measured_m:.2f} m, zaxira bilan) = {cable_m} m"
            ),
            qty=cable_m,
            unit="m",
            price_uzs=price_per_m,
            category="elektr",
            is_approximate=False,
            **shop,
            warning=(
                "Kabel uzunligi joylashtirilgan elektr sxemasi bo'yicha "
                "o'lchangan. Elektrik sxemasini elektrik ustasi bilan "
                f"tasdiqlang.{norm_warning_suffix}"
            ),
        )

    # Derive point count from user-placed electricals and ceiling lights.
    state: dict = room.state or {}
    placed_electricals = state.get("electricals") or []
    # The room's own lights (counted on its scan) are wired already.
    placed_lights = [x for x in state.get("lights") or [] if not is_owned(x)]
    actual_count = len(placed_electricals) + len(placed_lights)

    # No point placed and no measured run: no cable. Billing a guessed 8 points here put
    # cable in the estimate of every room, electrics or not (phone QA 2026-12 K11).
    if actual_count == 0:
        return None
    elec_points = actual_count
    is_approximate = False
    warning_text = (
        "Elektr kabel hisob-kitobi haqiqiy nuqtalar soniga asoslanadi. "
        f"Elektrik sxemasini elektrik ustasi bilan tasdiqlang.{norm_warning_suffix}"
    )

    cable_m = math.ceil(elec_points * avg_run_m * slack)
    return _make_line(
        label="Elektr kabel",
        formula=(
            f"{elec_points} nuqta × {avg_run_m} m × "
            f"{slack} (zaxira) = {cable_m} m"
        ),
        qty=cable_m,
        unit="m",
        price_uzs=price_per_m,
        category="elektr",
        is_approximate=is_approximate,
        warning=warning_text,
        **shop,
    )


def _ceiling_finish_lines(
    room: "Room", norms_map: "dict[str, Norm]", catalog: dict, ceiling_state: str | None,
) -> list[ComputedLine]:
    """The ceiling's own finish (2026-11-18), whatever is built under it (the bare slab or a
    board ceiling): primed until it is puttied, then painted, with the painter's work, over the
    floor's area. A bathroom's paint is a moisture-resistant one. The paint is the shop's median
    (nobody picks a ceiling paint yet), else the fallback price; approximate either way."""
    from app.services.tile_work import load_tile_norms

    area = _float(room.floor_area)
    if area <= 0:
        return []
    wet = _is_bathroom(room)
    head = "Namga chidamli shift bo'yog'i" if wet else "Shift bo'yog'i"
    lines: list[ComputedLine] = []

    if stage_index(ceiling_state) < stage_index(STAGE_SHPAKLOVKA):
        grunt_norm = norms_map.get("grunt")
        params = grunt_norm.params if grunt_norm and grunt_norm.params else {}
        rate = float(params.get("rate_kg_m2", PRIMER_RATE_KG_M2))
        bag_kg, bag_price = int(params.get("bag_kg", PRIMER_BAG_KG)), int(params.get("bag_price_uzs", PRIMER_BAG_PRICE_UZS))
        material = catalog.get("grunt")
        shop = _primer_from_shop(material)
        label = f"Shift grunti (asosiy qatlam) {bag_kg} kg qop"
        pack_unit, line_unit = "kg", "qop"
        if shop:
            bag_kg, pack_unit, bag_price, own_rate = shop
            rate = own_rate or rate
            label = f"Shift grunti: {_named(material.name_uz, f'{bag_kg:g} {pack_unit}')}"
            line_unit = "dona" if pack_unit == "litr" else "qop"
        kg = math.ceil(area * rate)
        bags = max(1, math.ceil(kg / bag_kg))
        lines.append(_make_line(
            label=label, formula=f"{area:.1f} m² × {rate:g} {pack_unit}/m² = {kg} {pack_unit} → {bags} {line_unit}",
            qty=bags, unit=line_unit, price_uzs=bag_price, category="shift_boyoq",
            is_approximate=grunt_norm is None, warning=APPROXIMATE_NORM_NOTE if grunt_norm is None else None,
            **(_shop(material) if shop else {}),
        ))

    paint = catalog.get("finish:boyoq")
    if paint is not None:
        lines.append(_paint_only_line(
            paint, norms_map.get("boyoq"), area, [], is_approximate=True, warning=FINISH_STAND_IN_NOTE,
            label_head=head, category="shift_boyoq",
        ))
    else:
        line = _paint_only_line(
            _PaintMaterialLike("", PAINT_FALLBACK_PRICE_PER_LITER_UZS), norms_map.get("boyoq"), area, [],
            is_approximate=True, warning="Material tanlanmagan — taxminiy narx ishlatildi.",
            label_head=head, category="shift_boyoq",
        )
        line.label = f"{head} (material tanlanmagan)"
        lines.append(line)

    work = int(load_tile_norms()["work_ceiling_paint_m2_uzs"])
    qty = _round2(area)
    lines.append(_make_line(
        label="Ish: shiftni bo'yash", formula=f"{_qty_text(qty)} m² × {work:,} so'm".replace(",", " "),
        qty=qty, unit="m²", price_uzs=work, category="shift_boyoq",
    ))
    return lines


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


# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------

def recompute_totals(lines: list[ComputedLine]) -> ComputedEstimate:
    """Roll a (possibly post-processed) line list up into a full
    ComputedEstimate. Shared by compute_estimate's own return and by the
    router's async AI-price-backfill pass (app.services.smeta_ai) — that
    pass mutates a line's price in place after compute_estimate returns
    and needs the exact same totals formula re-applied, not a hand-rolled
    duplicate that could drift from it.
    """
    total_exact_uzs = sum(ln.subtotal_uzs for ln in lines if not ln.is_approximate)
    total_approx_uzs = sum(ln.subtotal_uzs for ln in lines if ln.is_approximate)
    total_uzs = total_exact_uzs + total_approx_uzs
    total_min = int(total_uzs * 0.9)
    # Wider band on the approximate portion — its price is a guess, so the
    # upper bound should reflect that it could run considerably higher.
    total_max = int((total_exact_uzs + total_approx_uzs * 1.3) * 1.1)
    # has_electrical: any electrical line at all (none with no point placed).
    # electrical_confirmed: one not flagged approximate.
    has_electrical = any(ln.category == "elektr" for ln in lines)
    electrical_confirmed = any(
        ln.category == "elektr" and not ln.is_approximate for ln in lines
    )

    return ComputedEstimate(
        lines=lines,
        total_exact_uzs=total_exact_uzs,
        total_approx_uzs=total_approx_uzs,
        total_uzs=total_uzs,
        total_min=total_min,
        total_max=total_max,
        has_electrical=has_electrical,
        electrical_confirmed=electrical_confirmed,
    )


def compute_estimate(
    room: "Room",
    materials_map: dict[str, "Material"],
    norms_map: dict[str, "Norm"],
    current_state: str | None = None,
    floor_state: str | None = None,
    ceiling_state: str | None = None,
    wiring_meters: float | None = None,
    catalog: "dict[str, Material] | None" = None,
) -> ComputedEstimate:
    """Compute a full smeta for *room*.

    Parameters
    ----------
    room:
        SQLAlchemy Room ORM instance with all area fields populated.
    materials_map:
        Mapping of ``str(material.id)`` to Material ORM objects.
        Should contain every material referenced by ``room.surfaces``.
    norms_map:
        Mapping of ``norm.material_key`` to Norm ORM objects.
    current_state:
        Construction-progress stage (see STAGE_ORDER). Callers should always
        pass the room's real RoomState (routers default to "xom" — raw
        shell — when a room has none yet). Prep stages already completed
        (suvoq / grunt+shpatlyovka) are skipped — this is the "delta"
        mechanic. Omitting it (``None``) is treated as "xom", the safest
        default: every prep line is included rather than silently skipped.
        See app.services.delta.compute_delta for the full
        current-vs-finished comparison built on top of this.
    floor_state / ceiling_state:
        Optional per-surface overrides. When a surface's stage is already
        "tayyor" (finished), its material line is skipped entirely — the
        surface already exists and needs no further material spend.
    wiring_meters:
        The cable run measured off the room's placed electrical layout
        (``room_electrical.wiring_meters``, a Numeric that arrives as
        Decimal). Callers must load it eagerly and pass it in — this
        function is sync and pure and never touches the DB. Omitting it
        falls back to the per-point average estimate.

    catalog:
        The shop products the estimate prices its own lines from, by ``smeta_key``
        ("suvoq", "grunt", "shpatlyovka", "plintus", "kabel", "gipsokarton", "profil",
        "led_lenta", "light:<type>"): the cheapest active product for each, see
        app.services.estimate_catalog; and, under furniture_catalog_key(id), the shop
        Furniture rows placed in the room (priced and named from the row). A line whose key is missing (or whose product
        does not say how much a pack holds) keeps the norm/constant price and its
        "taxminiy" flag, exactly as before.

    Returns
    -------
    ComputedEstimate
        All line items and rolled-up totals.  No DB writes.
    """
    surfaces: dict[str, str] = room.surfaces or {}
    # The building materials the user picked in the studio (2026-12-14, seller step 7) price their keys
    # everywhere the estimate uses them, in place of the cheapest.
    catalog = {**(catalog or {}), **{k: v for k, v in _picked_products(surfaces, materials_map).items()
                                     if k in BUILDING_PICKABLE_KEYS}}
    lines: list[ComputedLine] = []

    # Identify wall vs floor surfaces
    wall_mids = {
        v for k, v in surfaces.items()
        if _is_wall_surface_key(k) and v
    }
    floor_mid: str | None = surfaces.get("floor")

    wall_materials: list = [
        materials_map[mid] for mid in wall_mids if mid in materials_map
    ]
    wall_categories: set[str] = {m.category for m in wall_materials}

    # Wall surfaces map: wall_key -> material_id (includes 'ALL' key)
    wall_surfaces_map: dict[str, str] = {
        k: v for k, v in surfaces.items()
        if _is_wall_surface_key(k) and v
    }

    wall_coverings_state: dict = _design_state(room).get("wallCoverings", {})
    has_any_oboy = any(
        isinstance(c, dict) and c.get("kind") == "oboy"
        for c in wall_coverings_state.values()
    )
    # Mirrors has_any_oboy: a painted wall recorded only in wallCoverings
    # (the normal studio flow — see DesignPanel's paint picker) must trigger
    # prep and the paint finish line even when `surfaces` never resolved to
    # a real boyoq Material at all. Before this, "boyoq" in wall_categories
    # was the ONLY paint gate — derived solely from `surfaces` — so a room
    # painted through the studio's actual paint picker got no prep and no
    # paint line whatsoever, because nothing in that flow ever wrote to
    # `surfaces`.
    has_any_paint = any(
        isinstance(c, dict) and c.get("kind") == "paint"
        for c in wall_coverings_state.values()
    ) or bool(_tile_above_areas(room))
    # Same reasoning again for a custom-uploaded photo wallpaper ("texture"
    # kind) — it needs plaster/primer/putty under it exactly like oboy does,
    # even though its finish line itself can't be priced deterministically
    # (see _texture_line below).
    has_any_texture = any(
        isinstance(c, dict) and c.get("kind") == "texture"
        for c in wall_coverings_state.values()
    )
    needs_wall_prep = bool(wall_categories) or has_any_oboy or has_any_paint or has_any_texture

    # Demolition, screed and debris the client chose in the studio (2026-12-06), first in the order
    # work is done and whatever the stage.
    lines.extend(_extra_work_lines(room, catalog))

    # ------------------------------------------------------------------ #
    # 0. Wall prep (suvoq → shpaklovka) — delta-gated, computed ONCE      #
    #    regardless of whether the finish is paint or wallpaper, so       #
    #    mixed-finish rooms never double-count prep material.             #
    # ------------------------------------------------------------------ #
    # The plaster chosen in the Suvoq stage (a layer, or the shop product): a line of its own
    # even before any wall finish is picked (phone QA 2026-12 K11). Primer and putty still
    # come with a finish only.
    plaster_mm = plaster_thickness_mm(room)
    plaster_pick = _picked_products(surfaces, materials_map).get("suvoq")
    plaster_chosen = plaster_mm is not None or plaster_pick is not None
    if (needs_wall_prep or plaster_chosen) and _float(room.net_wall_area) > 0:
        idx = stage_index(current_state)
        net_wall = _float(room.net_wall_area)
        if idx < stage_index(STAGE_SUVOQ):
            lines.append(_plaster_line(room, norms_map, plaster_pick or catalog.get("suvoq"), plaster_mm))
            lines.append(_finish_work_line("Ish: devorni suvoqlash", net_wall, "m²", "work_plaster_m2_uzs", "suvoq"))
        if needs_wall_prep and idx < stage_index(STAGE_SHPAKLOVKA):
            lines.append(_grunt_line(room, norms_map, catalog.get("grunt")))
            lines.append(_finish_work_line("Ish: devorni gruntlash", net_wall, "m²", "work_primer_m2_uzs", "grunt"))
            tiled_m2 = sum(a for _, a in _tile_wall_areas(room))
            putty = _putty_line(room, norms_map, catalog.get("shpatlyovka"), tiled_m2)
            if putty is not None:
                lines.append(putty)
                lines.append(_finish_work_line(
                    "Ish: devorni shpatlyovkalash", net_wall - tiled_m2, "m²", "work_putty_m2_uzs", "shpatlyovka",
                ))

    # ------------------------------------------------------------------ #
    # 1. Paint (boyoq) finish — triggered by EITHER a resolved boyoq       #
    #    Material in `surfaces` OR a "paint" kind recorded in the studio's #
    #    wallCoverings state (the normal flow — see has_any_paint above).  #
    #    A group that resolves no boyoq material at all (neither its own  #
    #    nor a same-room fallback) still gets a line, flagged approximate #
    #    at a hardcoded per-litre price — never silently dropped.         #
    # ------------------------------------------------------------------ #
    if has_any_paint or "boyoq" in wall_categories:
        boyoq_materials_in_room = [m for m in wall_materials if m.category == "boyoq"]
        fallback_boyoq_mat = boyoq_materials_in_room[0] if boyoq_materials_in_room else None
        boyoq_norm = norms_map.get("boyoq")
        painted_m2 = 0.0
        for mat_id, area, wall_ids in _painted_wall_areas(room, wall_surfaces_map, materials_map):
            if area <= 0:
                continue
            painted_m2 += area
            material = materials_map.get(mat_id) if mat_id else None
            if material is not None and material.category == "boyoq":
                lines.append(_paint_only_line(material, boyoq_norm, area, wall_ids))
            elif fallback_boyoq_mat is not None:
                lines.append(_paint_only_line(fallback_boyoq_mat, boyoq_norm, area, wall_ids))
            elif catalog.get("finish:boyoq") is not None:
                lines.append(_paint_only_line(
                    catalog["finish:boyoq"], boyoq_norm, area, wall_ids,
                    is_approximate=True, warning=FINISH_STAND_IN_NOTE,
                ))
            else:
                stand_in = _PaintMaterialLike(
                    "Bo'yoq (material tanlanmagan)", PAINT_FALLBACK_PRICE_PER_LITER_UZS,
                )
                lines.append(_paint_only_line(
                    stand_in, boyoq_norm, area, wall_ids,
                    is_approximate=True,
                        warning=(
                            "Material tanlanmagan — taxminiy narx ishlatildi. "
                            "Devor uchun bo'yoq tanlang."
                        ),
                    ))
        # The painter's work over every painted wall at once (the ceiling's is its own line).
        lines.append(_finish_work_line("Ish: devorni bo'yash", painted_m2, "m²", "work_wall_paint_m2_uzs", "boyoq"))

    # ------------------------------------------------------------------ #
    # 2. Wallpaper (oboy) finish — per-wall from design state             #
    # ------------------------------------------------------------------ #
    if has_any_oboy:
        oboy_norm = norms_map.get("oboy")
        lines.extend(_wallpaper_lines(
            room, wall_surfaces_map, materials_map, oboy_norm, norms_map, catalog.get("finish:oboy"),
        ))

    # ------------------------------------------------------------------ #
    # 2b. Custom photo wallpaper ("texture") — no catalog price exists;   #
    #     always emitted needing an AI price (see recompute_totals /      #
    #     app.services.smeta_ai for how the router backfills it).         #
    # ------------------------------------------------------------------ #
    # A kitchen backsplash (spec 2026-11-14): its own lines; a tiled wall it covers is not tiled twice.
    splash_lines, splash_tile_m2, splash_cover = _backsplash_lines(room, catalog or {})
    tiled = [(wall, max(0.0, area - splash_cover.get(wall, 0.0))) for wall, area in _tile_wall_areas(room)]
    wall_tile_m2 = sum(area for _, area in tiled)
    if has_any_texture:
        # A shop's wallpaper from the library is priced by the roll; a user's own photo
        # has no price and keeps the AI-priced placeholder.
        shop_lines, priced_urls = _shop_wallpaper_lines(room, catalog)
        lines.extend(shop_lines)
        for url, area, wall_ids in _texture_wall_areas(room):
            if area <= 0 or url in priced_urls:
                continue
            lines.append(_texture_line(url, area, wall_ids))
        # Wall tile is a texture to the studio, but it is bought by the square metre.
        if wall_tile_m2 > 0:
            lines.extend(_wall_tile_lines(room, tiled, catalog, materials_map))

    # Hanging the wallpaper, a shop's roll or the user's own print alike (2026-12-05).
    lines.append(_finish_work_line("Ish: oboy yopishtirish", _wallpaper_wall_m2(room), "m²", "work_wallpaper_m2_uzs", "oboy"))

    # ------------------------------------------------------------------ #
    # 3. Floor covering — skipped entirely when floor_state is finished   #
    # ------------------------------------------------------------------ #
    floor_already_done = floor_state == "tayyor"
    floor_mat = materials_map.get(floor_mid) if floor_mid else None
    # The shop products the user picked in the studio for the estimate's own lines; a plinth pick
    # (2026-12-14) prices the skirting in place of the cheapest one.
    picked = _picked_products(surfaces, materials_map)
    plinth = picked.get("plintus") or catalog.get("plintus")
    if floor_mat is None and not floor_already_done:
        lines.extend(_designed_floor_lines(room, norms_map, {**catalog, "plintus": plinth} if plinth else catalog))
    if floor_mat is not None and not floor_already_done:
        if floor_mat.category in ("laminat", "parket"):
            laminat_norm = norms_map.get("laminat") or norms_map.get("parket")
            if _float(room.floor_area) > 0:
                lines.extend(_laminate_lines(room, floor_mat, laminat_norm, norms_map, plinth))
        elif floor_mat.category == "plitka":
            if _float(room.floor_area) > 0:
                lines.extend(_tile_lines(room, floor_mat, norms_map, plinth))

    # 3a. Tile work: adhesive, grout and laying, for the floor and wall tile together.
    lines.extend(splash_lines)
    lines.extend(_tile_work_lines(_floor_tile_area_m2(room, floor_mat, floor_already_done), wall_tile_m2, catalog, splash_tile_m2))
    # 3a'. A bathroom is waterproofed whatever it is finished in.
    lines.extend(_waterproofing_lines(room, catalog, floor_already_done))
    # 3a''. An electric heated floor under the tile, when ticked (2026-11-18).
    lines.extend(_heated_floor_lines(room, catalog or {}, floor_already_done))

    # ------------------------------------------------------------------ #
    # 3b. Ceiling construction — skipped entirely when ceiling_state is   #
    #     finished, same reasoning as floor_already_done above.           #
    # ------------------------------------------------------------------ #
    ceiling_catalog = {**catalog, **picked}
    ceiling_already_done = ceiling_state == "tayyor"
    if not ceiling_already_done and _is_stretch_ceiling(room):
        # A stretch ceiling is the ceiling's finish: no board, primer or paint under it (part D).
        lines.extend(_stretch_ceiling_lines(room, picked.get("natyajnoy")))
    elif not ceiling_already_done:
        lines.extend(_ceiling_construction_lines(room, norms_map, ceiling_catalog, set(picked)))
        lines.extend(_ceiling_finish_lines(room, norms_map, ceiling_catalog, ceiling_state))

    # The cornice the studio draws (a choice of its own, made by the user or a ready-made
    # style), so it is listed whatever stage the ceiling itself is at.
    galtel = _galtel_line(room, ceiling_catalog.get("galtel"))
    if galtel is not None:
        lines.append(galtel)
        lines.append(_galtel_work_line(room))
    # 3c. The shop doors and windows picked for the openings (2026-12-14) and fitting the room's
    # doors and windows (2026-12-05), whatever the stage.
    lines.extend(_opening_product_lines(room, materials_map))
    lines.extend(_install_work_lines(room))

    # ------------------------------------------------------------------ #
    # 4. Furniture ("jihoz") — every distinct item the user has placed     #
    # ------------------------------------------------------------------ #
    furniture = _furniture_lines(room, catalog)
    lines.extend(furniture)
    lines.extend(_assembly_work_lines(room, catalog, furniture))
    # A towel rail the user picked from a shop (2026-11-15), and every other plumbing part (2026-12-14),
    # prices its line in place of the cheapest.
    plumbing_picks = {k: v for k, v in picked.items() if k in PLUMBING_PICKABLE_KEYS}
    lines.extend(_plumbing_lines(room, {**catalog, **plumbing_picks}))
    lines.extend(_owned_work_lines(room, catalog))
    # 4a. Heating radiators placed in the studio (part D, 2026-12-06), in any room.
    lines.extend(_radiator_lines(room, picked.get("radiator")))

    # ------------------------------------------------------------------ #
    # 4b. Light fixtures — the purchase price of each placed light. Separate #
    #     from the electrical line below, which only prices the wiring.    #
    # ------------------------------------------------------------------ #
    # The electrical products the user picked in the studio (2026-12-14) price their lines in
    # place of the cheapest: lights by type here, the cable and the wall devices below.
    elec_catalog = {**catalog, **{k: v for k, v in picked.items() if k in ELECTRICAL_PICKABLE_KEYS}}
    lines.extend(_light_lines(room, elec_catalog))
    lines.extend(_light_work_lines(room, catalog))
    # 4b'. A bathroom's extractor fan, with the electrics but not of the wiring plan.
    lines.extend(_fan_lines(room, catalog, norms_map))

    # ------------------------------------------------------------------ #
    # 5. Electrical — measured cable run when the room has a placed plan,  #
    #    otherwise actual point counts from state, otherwise a guess.      #
    # ------------------------------------------------------------------ #
    elec_line = _electrical_line(room, norms_map, wiring_meters, elec_catalog.get("kabel"))
    if elec_line is not None:
        lines.append(elec_line)
        # 5a. The electrician's chase for that cable and the laying of it, by the same metres and
        #     as approximate as the cable itself.
        for label, key in (("Ish: shtroba (elektr kabeli)", "electrics.work_chase_m_uzs"),
                           ("Ish: kabel yotqizish", "electrics.work_cable_m_uzs")):
            lines.append(_finish_work_line(label, elec_line.qty, "m", key, "elektr",
                                           is_approximate=elec_line.is_approximate, file="bathroom_extras"))
    # 5b. The devices on those points, and the work of fitting them.
    lines.extend(_electrical_device_lines(room, elec_catalog))

    lines = [ln for ln in lines if ln is not None]  # a work line with nothing to work
        # Totals — total_uzs is the FULL expected spend (exact + approximate).
    # Silently dropping approximate lines here used to understate the total
    # and (via app.services.delta) could zero out delta_savings_uzs whenever
    # the only difference between two stages was an approximately-priced
    # prep line with no matching Norm row.
    return recompute_totals(lines)
