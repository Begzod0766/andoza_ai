"""Pydantic schema for the subset of Apple RoomPlan `CapturedRoom` JSON the
backend consumes — the server-side mirror of the Flutter models in
`lib/features/room_scan/models/captured_room.dart` (Phase 3.1).

Parsing is deliberately defensive (see :func:`parse_captured_room`): unknown
keys are ignored, malformed entries skipped, unknown object categories fall back
to ``other``. This keeps the endpoint tolerant of RoomPlan SDK drift, exactly
like the Dart parser.
"""
from __future__ import annotations

import math
import re
from enum import Enum
from typing import Any

from pydantic import BaseModel


class ScanConfidence(str, Enum):
    high = "high"
    medium = "medium"
    low = "low"


class ScanObjectCategory(str, Enum):
    table = "table"
    chair = "chair"
    sofa = "sofa"
    bed = "bed"
    storage = "storage"
    refrigerator = "refrigerator"
    stove = "stove"
    sink = "sink"
    toilet = "toilet"
    bathtub = "bathtub"
    washer = "washer"
    television = "television"
    fireplace = "fireplace"
    stairs = "stairs"
    other = "other"


class Vec3(BaseModel):
    x: float
    y: float
    z: float


class ScanTransform(BaseModel):
    """4×4 column-major (Apple `simd_float4x4`); element (row r, col c) at
    index ``c*4 + r``."""

    m: list[float]

    @property
    def translation(self) -> Vec3:
        return Vec3(x=self.m[12], y=self.m[13], z=self.m[14])

    @property
    def y_rotation_rad(self) -> float:
        # local X axis (column 0) projected on XZ
        return math.atan2(self.m[2], self.m[0])


def _identity() -> ScanTransform:
    return ScanTransform(m=[1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])


class ScanSurface(BaseModel):
    dimensions: Vec3
    transform: ScanTransform
    confidence: ScanConfidence = ScanConfidence.medium


class ScanObject(BaseModel):
    category: ScanObjectCategory
    dimensions: Vec3
    transform: ScanTransform
    confidence: ScanConfidence = ScanConfidence.medium
    #: RoomPlan attribute values (iOS 17+), e.g. "TableShapeType.circularElliptic".
    attributes: list[str] = []


class ScanSection(BaseModel):
    """A RoomPlan section (iOS 17+): what kind of room part of the scan is.
    ``label`` is Apple's Section.Label raw value (livingRoom, bedroom, bathroom,
    kitchen, diningRoom, unidentified); ``center`` is in the scan's world frame."""

    label: str
    center: Vec3
    story: int = 0


class CapturedRoom(BaseModel):
    walls: list[ScanSurface] = []
    doors: list[ScanSurface] = []
    windows: list[ScanSurface] = []
    openings: list[ScanSurface] = []
    objects: list[ScanObject] = []
    sections: list[ScanSection] = []
    #: RoomPlan's floor outlines (iOS 17+), each a list of world (x, z) points, metres.
    floors: list[list[tuple[float, float]]] = []


# ─────────────────────────── defensive parsing ───────────────────────────

def _to_float(v: Any) -> float | None:
    if isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        return float(v)
    if isinstance(v, str):
        try:
            return float(v)
        except ValueError:
            return None
    return None


def _vec3(raw: Any) -> Vec3 | None:
    if not isinstance(raw, list) or len(raw) < 3:
        return None
    x, y, z = _to_float(raw[0]), _to_float(raw[1]), _to_float(raw[2])
    if x is None or y is None or z is None:
        return None
    return Vec3(x=x, y=y, z=z)


def _transform(raw: Any) -> ScanTransform:
    if not isinstance(raw, list):
        return _identity()
    flat: list[float] = []
    if raw and isinstance(raw[0], list):  # nested 4×4 → flatten column-major
        for col in raw:
            if not isinstance(col, list):
                return _identity()
            for v in col:
                d = _to_float(v)
                if d is None:
                    return _identity()
                flat.append(d)
    else:
        for v in raw:
            d = _to_float(v)
            if d is None:
                return _identity()
            flat.append(d)
    return ScanTransform(m=flat) if len(flat) == 16 else _identity()


def _confidence(raw: Any) -> ScanConfidence:
    if isinstance(raw, str):
        try:
            return ScanConfidence(raw.lower())
        except ValueError:
            return ScanConfidence.medium
    return ScanConfidence.medium


_CATEGORY_ALIASES = {
    "oven": ScanObjectCategory.stove,
    "washerdryer": ScanObjectCategory.washer,
    "dishwasher": ScanObjectCategory.washer,
}


def _category(raw: Any) -> ScanObjectCategory:
    key: str | None = None
    if isinstance(raw, str):
        key = raw
    elif isinstance(raw, dict) and raw:
        key = str(next(iter(raw.keys())))
    if key is None:
        return ScanObjectCategory.other
    key = key.lower()
    if key in _CATEGORY_ALIASES:
        return _CATEGORY_ALIASES[key]
    try:
        return ScanObjectCategory(key)
    except ValueError:
        return ScanObjectCategory.other


def _surfaces(raw: Any) -> list[ScanSurface]:
    out: list[ScanSurface] = []
    if not isinstance(raw, list):
        return out
    for e in raw:
        if not isinstance(e, dict):
            continue
        dims = _vec3(e.get("dimensions"))
        if dims is None:
            continue
        out.append(ScanSurface(
            dimensions=dims,
            transform=_transform(e.get("transform")),
            confidence=_confidence(e.get("confidence")),
        ))
    return out


def _objects(raw: Any) -> list[ScanObject]:
    out: list[ScanObject] = []
    if not isinstance(raw, list):
        return out
    for e in raw:
        if not isinstance(e, dict):
            continue
        dims = _vec3(e.get("dimensions"))
        if dims is None:
            continue
        out.append(ScanObject(
            category=_category(e.get("category")),
            dimensions=dims,
            transform=_transform(e.get("transform")),
            confidence=_confidence(e.get("confidence")),
            attributes=_attributes(e.get("attributeValues")),
        ))
    return out


_ATTRIBUTE = re.compile(r"^[A-Za-z]{1,40}\.[A-Za-z]{1,40}$")
_MAX_ATTRIBUTES = 16


def _attributes(raw: Any) -> list[str]:
    """The phone's ``attributeValues``: "<type>.<case>" strings, junk and repeats dropped."""
    out: list[str] = []
    if not isinstance(raw, list):
        return out
    for v in raw:
        if isinstance(v, str) and _ATTRIBUTE.match(v) and v not in out:
            out.append(v)
        if len(out) >= _MAX_ATTRIBUTES:
            break
    return out


def _sections(raw: Any) -> list[ScanSection]:
    out: list[ScanSection] = []
    if not isinstance(raw, list):
        return out
    for e in raw:
        if not isinstance(e, dict):
            continue
        label, center = e.get("label"), _vec3(e.get("center"))
        if not isinstance(label, str) or not label or len(label) > 40 or center is None:
            continue
        story = e.get("story")
        out.append(ScanSection(label=label, center=center,
                               story=int(story) if isinstance(story, (int, float)) and not isinstance(story, bool) else 0))
    return out


_MAX_FLOOR_CORNERS = 64
_MAX_FLOORS = 8


def _xz(p: Any) -> tuple[float, float] | None:
    if not isinstance(p, list) or len(p) < 2:
        return None
    x, z = _to_float(p[0]), _to_float(p[1])
    if x is None or z is None or not (math.isfinite(x) and math.isfinite(z)):
        return None
    return (x, z)


def _floor_polygons(raw: Any) -> list[list[tuple[float, float]]]:
    """The phone's ``floorPolygons``: ``[[[x, z], ...], ...]`` in world metres.
    An outline with a bad point, or under 3 / over 64 points, is dropped whole."""
    out: list[list[tuple[float, float]]] = []
    if not isinstance(raw, list):
        return out
    for poly in raw[:_MAX_FLOORS]:
        if not isinstance(poly, list) or not 3 <= len(poly) <= _MAX_FLOOR_CORNERS:
            continue
        pts = [_xz(p) for p in poly]
        if all(p is not None for p in pts):
            out.append(pts)  # type: ignore[arg-type]
    return out


def _apple_floors(raw: Any) -> list[list[tuple[float, float]]]:
    """Apple's own ``floors`` encoding (a CapturedRoom.Surface each): its
    ``polygonCorners`` are local to its ``transform``; world XZ is
    ``transform * (corner, 1)`` — the same column-major matrix walls use."""
    out: list[list[tuple[float, float]]] = []
    if not isinstance(raw, list):
        return out
    for e in raw[:_MAX_FLOORS]:
        if not isinstance(e, dict):
            continue
        corners = e.get("polygonCorners")
        if not isinstance(corners, list) or not 3 <= len(corners) <= _MAX_FLOOR_CORNERS:
            continue
        m = _transform(e.get("transform")).m
        pts: list[tuple[float, float]] = []
        for c in corners:
            v = _vec3(c)
            if v is None:
                break
            pts.append((m[0] * v.x + m[4] * v.y + m[8] * v.z + m[12],
                        m[2] * v.x + m[6] * v.y + m[10] * v.z + m[14]))
        else:
            out.append(pts)
    return out


def parse_captured_room(raw: dict) -> CapturedRoom:
    """Defensively parse a raw RoomPlan JSON dict into a [CapturedRoom]."""
    return CapturedRoom(
        walls=_surfaces(raw.get("walls")),
        doors=_surfaces(raw.get("doors")),
        windows=_surfaces(raw.get("windows")),
        openings=_surfaces(raw.get("openings")),
        objects=_objects(raw.get("objects")),
        # `roomSections` is what the phone writes itself (RoomScanExtras.swift);
        # Apple's own `sections` encoding is read only when that is absent.
        sections=_sections(raw.get("roomSections") if raw.get("roomSections") is not None else raw.get("sections")),
        # `floorPolygons` is the phone's own (RoomScanExtras.swift, world XZ);
        # Apple's `floors` surfaces are read only when that is absent.
        floors=(_floor_polygons(raw.get("floorPolygons")) if raw.get("floorPolygons") is not None
                else _apple_floors(raw.get("floors"))),
    )
