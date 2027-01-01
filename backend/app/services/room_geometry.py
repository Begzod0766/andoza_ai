"""Pure geometry helpers for room metrics — no DB, no HTTP, no side effects.

Keeping these separate from the router allows them to be imported and tested
without pulling in FastAPI or Celery (which are router-level dependencies).
"""
from __future__ import annotations

import math

from fastapi import HTTPException, status

from app.schemas.room import RoomGeometry


def shoelace(vertices: list[tuple[float, float]]) -> float:
    """Polygon area via the shoelace formula (all values in metres)."""
    n = len(vertices)
    area = 0.0
    for i in range(n):
        x1, y1 = vertices[i]
        x2, y2 = vertices[(i + 1) % n]
        area += x1 * y2 - x2 * y1
    return abs(area) / 2.0


# Openings that fill their wall to the millimetre add up to a hair more than it
# in floats (0.8 x 2.7 + 2.0 x 2.7 against 2.8 x 2.7). A square millimetre.
_AREA_SLACK_M2 = 1e-6


def compute_metrics(geometry: RoomGeometry, ceiling_h: float) -> dict:
    """Compute derived metrics for an N-wall room geometry.

    Supports both legacy 4-wall rectangles and arbitrary N-wall polygons.
    For legacy rooms the schema normalizer pre-computes `geometry.vertices`;
    N-wall rooms must supply `vertices` explicitly.
    All lengths must be in metres — no unit conversion is applied.
    """
    walls = geometry.walls

    if geometry.floor_polygon:
        # RoomPlan's measured floor outline (iOS 17 scans): the real floor,
        # also when the wall loop was traced badly. The ceiling is the same
        # outline, and the estimate reads its area from floor_area too.
        floor_area = shoelace(geometry.floor_polygon)
    elif geometry.vertices:
        floor_area = shoelace(geometry.vertices)
    elif len(walls) == 4:
        # Fallback: legacy rectangle without pre-computed vertices
        floor_area = walls[0].length * walls[1].length
    else:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Ko'pburchak xonalar uchun vertices maydoni talab qilinadi",
        )

    perimeter = sum(w.length for w in walls)

    for wall in walls:
        wall_area = wall.length * ceiling_h
        element_area = sum(el.width * el.height for el in wall.elements)
        if element_area > wall_area + _AREA_SLACK_M2:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Devor elementlari devor maydonidan oshib ketmoqda",
            )

    openings_count = sum(len(w.elements) for w in walls)
    openings_area = sum(
        el.width * el.height
        for w in walls
        for el in w.elements
    )
    gross_wall_area = perimeter * ceiling_h
    net_wall_area = max(0.0, gross_wall_area - openings_area)

    return {
        "floor_area": round(floor_area, 2),
        "perimeter": round(perimeter, 2),
        "net_wall_area": round(net_wall_area, 2),
        "openings_count": openings_count,
    }


# How far a vertex may move (metres) and still be "the same outline": the
# Studio stores millimetres and the phone re-derives the outline, so a resend
# of an unchanged room comes back a hair off.
_SAME_OUTLINE_M = 0.02


def keep_scanned_floor(new: RoomGeometry, stored: dict | None) -> None:
    """A PATCH that sends no ``floor_polygon`` keeps the stored one while the
    outline is unchanged — the Studio adding a door, the phone writing back a
    reviewed scan (andoza_ai_mobile #124), an old client that does not know
    the field. Once the outline moves, RoomPlan's floor no longer fits the
    room and the walls are the floor again. Sent explicitly, it is used as is
    (RoomGeometry has already checked it)."""
    if new.floor_polygon is not None or not isinstance(stored, dict):
        return
    floor, old = stored.get("floor_polygon"), stored.get("vertices")
    if not floor or not old or not new.vertices or len(old) != len(new.vertices):
        return
    if all(math.dist(a, b) <= _SAME_OUTLINE_M for a, b in zip(old, new.vertices)):
        new.floor_polygon = [(float(x), float(y)) for x, y in floor]
