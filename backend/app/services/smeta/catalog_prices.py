"""Furniture ("equipment") and light-fixture fallback prices, by catalog id, name and role.

Split out of app/services/smeta.py (2026-12-20) without any change to the code."""
from __future__ import annotations

import re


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


def _furniture_role(row: object, name: str) -> str:
    from app.services.ai_designer import infer_role  # ai_designer imports this module

    return infer_role(getattr(row, "category", None) if row is not None else None, str(name))
