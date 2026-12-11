"""A room's floor outline from RoomPlan (iOS 17 `CapturedRoom.floors`).

`RoomGeometry.floor_polygon` is that outline: metres, room-local, in the same
frame as `RoomGeometry.vertices` (the walls). It is optional and only ever
dropped, never refused: a polygon that is not a sane, simple outline lining up
with the walls is treated as absent, and the room falls back to its walls.
Pure helpers, no FastAPI; the Studio (frontend/src/lib/floorPolygon.ts) and the
phone (andoza_ai_mobile lib/features/room_scan/floor_polygon.dart) mirror them.
"""
from __future__ import annotations

import math
from collections.abc import Sequence

Point = tuple[float, float]

MAX_CORNERS = 64
MIN_AREA_M2 = 1.0
MAX_AREA_M2 = 400.0
MAX_COORD_M = 60.0
#: How far each side of the floor's bounding box may sit from the walls'.
LINE_UP_TOLERANCE_M = 0.5


def signed_area(poly: Sequence[Point]) -> float:
    n = len(poly)
    return sum(poly[i][0] * poly[(i + 1) % n][1] - poly[(i + 1) % n][0] * poly[i][1]
               for i in range(n)) / 2.0


def _cross(o: Point, a: Point, b: Point) -> float:
    return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])


def _segments_cross(p1: Point, p2: Point, q1: Point, q2: Point) -> bool:
    d1, d2 = _cross(q1, q2, p1), _cross(q1, q2, p2)
    d3, d4 = _cross(p1, p2, q1), _cross(p1, p2, q2)
    if ((d1 > 0) != (d2 > 0)) and ((d3 > 0) != (d4 > 0)) and d1 and d2 and d3 and d4:
        return True

    def on(a: Point, b: Point, c: Point, d: float) -> bool:
        return abs(d) < 1e-9 and min(a[0], b[0]) - 1e-9 <= c[0] <= max(a[0], b[0]) + 1e-9 \
            and min(a[1], b[1]) - 1e-9 <= c[1] <= max(a[1], b[1]) + 1e-9

    return on(q1, q2, p1, d1) or on(q1, q2, p2, d2) or on(p1, p2, q1, d3) or on(p1, p2, q2, d4)


def is_simple(poly: Sequence[Point]) -> bool:
    """No two non-adjacent edges touch (and no repeated corner)."""
    n = len(poly)
    if n < 3:
        return False
    for i in range(n):
        a1, a2 = poly[i], poly[(i + 1) % n]
        if math.dist(a1, a2) < 1e-6:
            return False
        for j in range(i + 1, n):
            if j == i or (j + 1) % n == i or j == (i + 1) % n:
                continue
            if _segments_cross(a1, a2, poly[j], poly[(j + 1) % n]):
                return False
    return True


def clean_floor_polygon(points: Sequence[Sequence[float]] | None) -> list[Point] | None:
    """[points] as a counter-clockwise outline, or None when it is not one:
    under 3 or over 64 corners, a bad number, a coordinate past 60 m, an area
    outside 1..400 m², or edges that cross."""
    if not points or len(points) < 3 or len(points) > MAX_CORNERS:
        return None
    poly: list[Point] = []
    for p in points:
        try:
            x, y = float(p[0]), float(p[1])
        except (TypeError, ValueError, IndexError):
            return None
        if not (math.isfinite(x) and math.isfinite(y)) or abs(x) > MAX_COORD_M or abs(y) > MAX_COORD_M:
            return None
        poly.append((x, y))
    area = signed_area(poly)
    if not MIN_AREA_M2 <= abs(area) <= MAX_AREA_M2 or not is_simple(poly):
        return None
    return poly if area > 0 else list(reversed(poly))


def bbox(poly: Sequence[Sequence[float]]) -> tuple[float, float, float, float]:
    xs = [p[0] for p in poly]
    ys = [p[1] for p in poly]
    return min(xs), min(ys), max(xs), max(ys)


def lines_up(floor: Sequence[Sequence[float]], vertices: Sequence[Sequence[float]] | None,
             tolerance: float = LINE_UP_TOLERANCE_M) -> bool:
    """Whether the floor sits where the walls are: every side of its bounding
    box within [tolerance] of theirs. Catches a floor in another frame or of
    another room, not a wall loop that traced the same room badly."""
    if not floor or not vertices or len(vertices) < 3:
        return False
    return all(abs(a - b) <= tolerance for a, b in zip(bbox(floor), bbox(vertices)))
