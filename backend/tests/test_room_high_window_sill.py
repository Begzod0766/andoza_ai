"""A high (clerestory) window keeps its real sill.

Prod room d69defc2 (2026-12-11, the owner's office): a 4.39 m high room with
two windows just under the ceiling. RoomPlan measured them right — centre Y
2.621 / 2.581, heights 0.703 / 0.723, with the walls' centre Y 0.8256 and
height 4.393 (floor at -1.371), i.e. sills of about 3.64 m and 3.59 m. Both
were saved at 0.90 m: `WallElement.sill_height` was capped at 2.5 m and the
converters fell back to 0.9 m above it. The cap is now the highest ceiling a
room may have; the room's own ceiling is the real bound.
"""
from __future__ import annotations

import pytest
from pydantic import ValidationError

from app.schemas.room import RoomCreate, WallElement
from app.schemas.room_scan import parse_captured_room
from app.services.room_scan_converter import _window_sill, convert_captured_room

_WALL_Y, _WALL_H = 0.8256, 4.393
_FLOOR_Y = _WALL_Y - _WALL_H / 2.0  # -1.3709


def _office() -> dict:
    """The office's shape: a 4 × 3 m box with both windows on the far wall."""
    def wall(length, m):
        return {"dimensions": [length, _WALL_H, 0.1], "transform": m}

    def window(x, y, h):
        return {"dimensions": [1.2, h, 0.05],
                "transform": [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, x, y, 1.5, 1]}

    return {
        "walls": [
            wall(4.0, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0.0, _WALL_Y, -1.5, 1]),
            wall(3.0, [0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 2.0, _WALL_Y, 0.0, 1]),
            wall(4.0, [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0.0, _WALL_Y, 1.5, 1]),
            wall(3.0, [0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, -2.0, _WALL_Y, 0.0, 1]),
        ],
        "windows": [window(-1.0, 2.621, 0.703), window(1.0, 2.581, 0.723)],
        "doors": [], "openings": [], "objects": [],
    }


def _windows(conv) -> list[WallElement]:
    return [e for w in conv.geometry.walls for e in w.elements if e.type == "deraza"]


def test_clerestory_windows_keep_their_real_sills():
    conv = convert_captured_room(parse_captured_room(_office()))
    assert abs(conv.ceiling_h - 4.393) < 1e-6
    sills = sorted(round(e.sill_height, 2) for e in _windows(conv))
    assert sills == [3.59, 3.64]
    for e in _windows(conv):
        assert e.sill_height + e.height <= conv.ceiling_h + 0.01


def test_converted_office_is_accepted_by_room_create_unchanged():
    conv = convert_captured_room(parse_captured_room(_office()))
    body = RoomCreate.model_validate({
        "name": "Ofis",
        "ceiling_h": conv.ceiling_h,
        "geometry": conv.geometry.model_dump(),
    })
    sills = sorted(round(e.sill_height, 2) for w in body.geometry.walls
                   for e in w.elements if e.type == "deraza")
    assert sills == [3.59, 3.64]


def test_sill_too_high_for_a_minimum_opening_is_lowered_not_dropped_to_0_9():
    from app.schemas.room_scan import ScanSurface, ScanTransform, Vec3

    w = ScanSurface(
        dimensions=Vec3(x=1.0, y=0.4, z=0.0),
        # bottom edge 4.25 m above the floor in a 4.393 m room
        transform=ScanTransform(m=[1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0,
                                   0, _FLOOR_Y + 4.25 + 0.2, 0, 1]),
    )
    assert abs(_window_sill(w, 0.4, _FLOOR_Y, 4.393) - (4.393 - 0.3)) < 1e-9


def test_room_create_accepts_a_high_sill_that_fits_under_its_ceiling():
    body = RoomCreate.model_validate({
        "name": "Ofis",
        "ceiling_h": 4.39,
        "geometry": {"walls": [
            {"id": "A", "length": 4.0, "elements": [
                {"type": "deraza", "width": 1.2, "height": 0.7, "sill_height": 3.64}]},
            {"id": "B", "length": 3.0, "elements": []},
            {"id": "C", "length": 4.0, "elements": []},
            {"id": "D", "length": 3.0, "elements": []},
        ]},
    })
    el = body.geometry.walls[0].elements[0]
    assert (el.sill_height, el.height) == (3.64, 0.7)


def test_sill_above_the_max_ceiling_is_still_refused():
    with pytest.raises(ValidationError):
        WallElement(type="deraza", width=1.0, height=0.5, sill_height=6.1)
