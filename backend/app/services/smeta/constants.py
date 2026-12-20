"""Shared constants of the estimate: pack sizes, fallback prices, waste factors, the smeta keys a
user can pick a product for, and the construction-progress stages (delta mechanic).

Split out of app/services/smeta.py (2026-12-20) without any change to the code."""
from __future__ import annotations

from typing import TYPE_CHECKING

from app.services.smeta.catalog_prices import LIGHT_CATALOG_PRICES_UZS

if TYPE_CHECKING:
    from app.models.material import Material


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
