"""Whether daylight can come into a room, and the relight mood that suits it.

The one rule the relight endpoint goes by; the Studio has the same rule in
``frontend/src/lib/daylight.ts`` (it picks the render prompt's light and the
moods it offers). Change both together.

Daylight comes through glass: a window (``deraza``) or a balcony door
(``balkon``, a glazed door to the balcony). A plain door (``eshik``) lets none
in. A room drawn with walls but none of those has no daylight. Relit with a
sun mood, such a room came back with window-shaped sun patches on its walls
(prod, 2026-12-21, a children's room made with the quick form and no openings).

A room whose walls are not known is left as it was: daylight.
"""
from __future__ import annotations

from typing import Any

# WallElement.type values (schemas/room.py) that let daylight in.
GLAZED_OPENINGS = frozenset({"deraza", "balkon"})

# Relight moods that are sunlight through a window, and the lamp-lit mood each
# becomes in a room with no daylight.
SUN_MOOD_FALLBACK = {
    "midday_light": "ambient_light",
    "golden_light": "warm_lamps",
    "blue_hour_light": "dimmed_mood",
}


def has_daylight(geometry: Any) -> bool:
    """``geometry`` as a room keeps it: ``{"walls": [{"elements": [{"type": ...}]}]}``."""
    walls = geometry.get("walls") if isinstance(geometry, dict) else None
    if not isinstance(walls, list) or not walls:
        return True
    for wall in walls:
        elements = wall.get("elements") if isinstance(wall, dict) else None
        for el in elements or []:
            if isinstance(el, dict) and el.get("type") in GLAZED_OPENINGS:
                return True
    return False


def lighting_for(lighting: str, geometry: Any) -> str:
    """The mood to relight with: a sun mood becomes its lamp-lit one in a room with no daylight."""
    if lighting in SUN_MOOD_FALLBACK and not has_daylight(geometry):
        return SUN_MOOD_FALLBACK[lighting]
    return lighting
