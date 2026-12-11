"""A scanned room must not be refused for an opening that merely does not fit.

2026-12-10: a LiDAR scan from the App Store app (1.0.7, build 41) could not be
saved — `POST /apartments/{id}/rooms` answered 422 and the whole room was lost.
Two checks refused the whole room for one measurement the scan got slightly
wrong:

* `RoomCreate.check_element_heights` — a door / window with
  `height + sill_height` above the ceiling (RoomPlan reports a pass-through a
  few cm taller than the median wall, or a window high on the wall);
* `compute_metrics` — the openings of one wall covering more than the wall
  (RoomPlan puts a door on a short jog of the outline).

On create (and on the room-scan upload, which re-converts the scan) such an
opening is now fitted to the room instead. Only data that cannot be repaired is
still refused, and edits (PATCH) keep the strict checks.
"""
from __future__ import annotations

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from app.schemas.room import RoomCreate, RoomGeometry, Wall, WallElement, fit_openings
from app.services.room_geometry import compute_metrics


def _rect_body(elements_a: list[dict], ceiling_h: float = 2.5) -> dict:
    return {
        "name": "Xona",
        "ceiling_h": ceiling_h,
        "geometry": {
            "walls": [
                {"id": "A", "length": 4.0, "elements": elements_a},
                {"id": "B", "length": 3.0, "elements": []},
                {"id": "C", "length": 4.0, "elements": []},
                {"id": "D", "length": 3.0, "elements": []},
            ]
        },
    }


def _el(body: RoomCreate, wall: int = 0, i: int = 0) -> WallElement:
    return body.geometry.walls[wall].elements[i]


def _fits(body: RoomCreate) -> None:
    for wall in body.geometry.walls:
        for el in wall.elements:
            assert el.height + el.sill_height <= body.ceiling_h + 0.01
            assert 0.3 <= el.height <= 3.5
            assert 0.0 <= el.sill_height <= body.ceiling_h - 0.3 + 1e-9
            assert 0.3 <= el.width <= 5.0
    # The router computes metrics next; it must not refuse the room either.
    compute_metrics(body.geometry, body.ceiling_h)


# ── height above the ceiling ────────────────────────────────────────────────


def test_a_door_taller_than_the_ceiling_is_cut_to_the_ceiling():
    body = RoomCreate.model_validate(
        _rect_body([{"type": "eshik", "width": 0.9, "height": 2.62, "position": 0.5}])
    )
    assert _el(body).height == pytest.approx(2.5)
    assert _el(body).sill_height == 0.0
    _fits(body)


def test_a_window_over_the_ceiling_keeps_its_sill_and_loses_height():
    body = RoomCreate.model_validate(
        _rect_body([{"type": "deraza", "width": 1.2, "height": 1.8, "sill_height": 0.9}])
    )
    assert _el(body).sill_height == pytest.approx(0.9)
    assert _el(body).height == pytest.approx(1.6)
    _fits(body)


def test_a_sill_that_leaves_no_room_is_lowered_to_keep_the_minimum_opening():
    body = RoomCreate.model_validate(
        _rect_body([{"type": "deraza", "width": 1.0, "height": 1.0, "sill_height": 2.4}])
    )
    assert _el(body).height == pytest.approx(0.3)
    assert _el(body).sill_height == pytest.approx(2.2)
    _fits(body)


def test_a_fitting_opening_is_left_exactly_as_sent():
    body = RoomCreate.model_validate(
        _rect_body([{"type": "deraza", "width": 1.2, "height": 1.4, "sill_height": 0.9}])
    )
    assert (_el(body).width, _el(body).height, _el(body).sill_height) == (1.2, 1.4, 0.9)


def test_the_old_one_centimetre_tolerance_is_kept():
    body = RoomCreate.model_validate(
        _rect_body([{"type": "eshik", "width": 0.9, "height": 2.505}])
    )
    assert _el(body).height == pytest.approx(2.505)


# ── openings covering more than their wall ──────────────────────────────────


def _polygon_body(short_wall_elements: list[dict], ceiling_h: float = 2.5) -> dict:
    # An L-ish outline with a 0.6 m jog (wall "1"), as a scan produces.
    return {
        "name": "Xona",
        "ceiling_h": ceiling_h,
        "geometry": {
            "vertices": [[0, 0], [4, 0], [4, 0.6], [3.4, 0.6], [3.4, 3], [0, 3]],
            "walls": [
                {"id": "0", "length": 4.0, "elements": []},
                {"id": "1", "length": 0.6, "elements": short_wall_elements},
                {"id": "2", "length": 0.6, "elements": []},
                {"id": "3", "length": 2.4, "elements": []},
                {"id": "4", "length": 3.4, "elements": []},
                {"id": "5", "length": 3.0, "elements": []},
            ],
        },
    }


def test_a_door_wider_than_its_short_wall_is_narrowed_to_the_wall():
    body = RoomCreate.model_validate(
        _polygon_body([{"type": "eshik", "width": 0.9, "height": 2.05}])
    )
    door = _el(body, wall=1)
    assert door.width <= 0.6
    assert door.height == pytest.approx(2.05)
    _fits(body)


def test_several_openings_on_one_wall_are_shrunk_until_they_fit():
    elements = [
        {"type": "eshik", "width": 0.6, "height": 2.4},
        {"type": "eshik", "width": 0.6, "height": 2.4},
    ]
    body = RoomCreate.model_validate(_polygon_body(elements))
    _fits(body)
    assert len(body.geometry.walls[1].elements) >= 1


# ── still refused: data that cannot be repaired ─────────────────────────────


def test_out_of_range_values_are_still_refused():
    with pytest.raises(ValidationError):
        RoomCreate.model_validate(_rect_body([{"type": "eshik", "width": 6.0, "height": 2.0}]))
    with pytest.raises(ValidationError):
        RoomCreate.model_validate(_rect_body([], ceiling_h=1.5))
    with pytest.raises(ValidationError):
        RoomCreate.model_validate(_rect_body([{"type": "deraza", "width": 1, "height": 1, "sill_height": 6.1}]))


# ── edits keep the strict checks ────────────────────────────────────────────


def test_compute_metrics_itself_still_refuses_openings_bigger_than_the_wall():
    # PATCH /rooms/{id} (the Studio) goes through compute_metrics without
    # fit_openings; a manual edit that does not fit is still an error there.
    geometry = RoomGeometry(walls=[
        Wall(id="A", length=0.6, elements=[WallElement(type="eshik", width=3.0, height=2.4)]),
        Wall(id="B", length=3.0),
        Wall(id="C", length=0.6),
        Wall(id="D", length=3.0),
    ])
    with pytest.raises(HTTPException) as exc:
        compute_metrics(geometry, 2.5)
    assert exc.value.status_code == 422


def test_fit_openings_is_a_no_op_on_a_room_that_fits():
    geometry = RoomGeometry(walls=[
        Wall(id="A", length=4.0, elements=[WallElement(type="eshik", width=0.9, height=2.0)]),
        Wall(id="B", length=3.0),
        Wall(id="C", length=4.0),
        Wall(id="D", length=3.0),
    ])
    before = geometry.model_dump()
    fit_openings(geometry, 2.7)
    assert geometry.model_dump() == before


# ── the room-scan upload re-converts the scan and must fit it too ───────────

from tests.test_room_scan_router import _FIXTURE, _usdz, ctx  # noqa: E402,F401
import app.routers.rooms as rooms_mod  # noqa: E402


def test_room_scan_upload_fits_an_opening_bigger_than_its_wall(ctx, monkeypatch):
    client, room, _db = ctx
    real = rooms_mod.convert_captured_room

    def _with_a_huge_pass_through(captured):
        conv = real(captured)
        wall = conv.geometry.walls[0]
        # Wider and taller than the wall itself: what a pass-through RoomPlan
        # pins to the wrong (short) wall looks like after the converter clamps.
        wall.elements.append(WallElement(type="eshik", width=5.0, height=3.5))
        wall.elements.append(WallElement(type="eshik", width=5.0, height=3.5))
        return conv

    monkeypatch.setattr(rooms_mod, "convert_captured_room", _with_a_huge_pass_through)
    resp = client.post(
        f"/api/v1/rooms/{room.id}/room-scan",
        data={"room_json": _FIXTURE},
        files=_usdz(),
    )
    assert resp.status_code == 200, resp.text
    ceiling = resp.json()["ceiling_h"]
    for wall in resp.json()["geometry"]["walls"]:
        area = sum(e["width"] * e["height"] for e in wall["elements"])
        assert area <= wall["length"] * ceiling + 1e-6
        for e in wall["elements"]:
            assert e["height"] + e["sill_height"] <= ceiling + 0.01
