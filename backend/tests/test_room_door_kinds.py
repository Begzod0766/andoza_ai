"""
Door type, hinge side and swing on a wall opening (`WallElement`).

The mobile AR scanner (andoza_ai_mobile #112) sends `door_kind`, `hinge`
(start/end along the wall's position axis) and `swing` on each door. Before
these fields existed pydantic dropped them silently, so every scanned door came
back as the studio's default leaf. They must survive a save and a reload, and
rooms saved before them must keep loading.
"""
from __future__ import annotations

import pytest
from pydantic import ValidationError

from app.schemas.room import RoomGeometry, WallElement


def _geometry(element: dict) -> dict:
    return {
        "walls": [
            {"id": "A", "length": 4.0, "elements": [element]},
            {"id": "B", "length": 3.0, "elements": []},
            {"id": "C", "length": 4.0, "elements": []},
            {"id": "D", "length": 3.0, "elements": []},
        ],
    }


DOOR = {"type": "eshik", "width": 0.9, "height": 2.0, "position": 0.3}


@pytest.mark.parametrize("kind", ["opening", "hinged", "double_hinged", "sliding", "double_sliding"])
@pytest.mark.parametrize("hinge", ["start", "end"])
@pytest.mark.parametrize("swing", ["in", "out", "both"])
def test_door_fields_round_trip_through_the_stored_json(kind, hinge, swing):
    sent = _geometry({**DOOR, "door_kind": kind, "hinge": hinge, "swing": swing})
    stored = RoomGeometry.model_validate(sent).model_dump()  # what lands in rooms.geometry
    reloaded = RoomGeometry.model_validate(stored)
    el = reloaded.walls[0].elements[0]
    assert (el.door_kind, el.hinge, el.swing) == (kind, hinge, swing)


def test_an_old_door_without_the_fields_still_loads():
    el = RoomGeometry.model_validate(_geometry(dict(DOOR))).walls[0].elements[0]
    assert el.door_kind is None and el.hinge is None and el.swing is None
    assert el.width == 0.9 and el.position == 0.3


@pytest.mark.parametrize(
    ("key", "value"),
    [("door_kind", "revolving"), ("hinge", "left"), ("swing", "sideways"), ("door_kind", 3)],
)
def test_an_unknown_value_is_rejected(key, value):
    with pytest.raises(ValidationError):
        WallElement.model_validate({**DOOR, key: value})


def test_a_window_drops_door_only_details():
    el = WallElement.model_validate(
        {"type": "deraza", "width": 1.2, "height": 1.4, "sill_height": 0.9,
         "door_kind": "hinged", "hinge": "end", "swing": "out"}
    )
    assert el.door_kind is None and el.hinge is None and el.swing is None


def test_a_balcony_door_keeps_them():
    el = WallElement.model_validate(
        {"type": "balkon", "width": 0.8, "height": 2.1, "door_kind": "sliding", "hinge": "end"}
    )
    assert el.door_kind == "sliding" and el.hinge == "end" and el.swing is None


def test_studio_angle_roundtrip_and_bounds():
    for angle in (0, 45, 90, 110):
        room = RoomGeometry.model_validate(_geometry({**DOOR, "open_angle": angle}))
        assert RoomGeometry.model_validate(room.model_dump()).walls[0].elements[0].open_angle == angle
    for angle in (-1, 111):
        with pytest.raises(ValidationError):
            WallElement.model_validate({**DOOR, "open_angle": angle})
