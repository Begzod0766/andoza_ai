"""The owner's answer to a scan check, and the scan frame kept for its card (2026-12-19)."""
from __future__ import annotations

import asyncio
import io
import json
from unittest.mock import AsyncMock, patch

import pytest
from PIL import Image

from app.services.room_scan_checks import (
    CHECK_ANSWERS, attach_frames, answer_check, frame_thumbnail,
)
from tests.test_room_scan_finish_router import _client, _frames, _patches, _room, _url

_WINDOW = {"code": "window_floor_to_ceiling", "status": "unconfirmed", "stage": "geometry",
           "target": {"type": "opening", "wall_id": "1", "element_id": "w1", "kind": "deraza"},
           "values": {}, "message": "…"}
_TILE = {"code": "tile_in_dry_room", "status": "unconfirmed", "stage": "finish",
         "target": {"type": "wall_finish", "wall_id": "2"}, "values": {}, "message": "…"}
_FINISH = {"walls": {"2": {"kind": "tile", "color": "#DDDDDD", "confidence": 0.45, "unconfirmed": True,
                           "tile_height_mm": 2500}}, "floor": None}


def _jpeg(w=1600, h=1200) -> bytes:
    out = io.BytesIO()
    Image.new("RGB", (w, h), (200, 180, 160)).save(out, "JPEG")
    return out.getvalue()


# ── pure ────────────────────────────────────────────────────────────────────
def test_the_answers_each_check_takes():
    assert CHECK_ANSWERS == {"window_floor_to_ceiling": ("window", "curtain", "balcony_door"),
                             "tile_in_dry_room": ("oboy", "tile", "other")}


@pytest.mark.parametrize("answer", ["window", "curtain", "balcony_door"])
def test_an_opening_answer_is_recorded_and_the_geometry_is_left_to_the_studio(answer):
    scan = {"checks": [_WINDOW, _TILE], "finish_analysis": _FINISH}
    out = answer_check(scan, "window_floor_to_ceiling", "1", "w1", answer, now="2026-12-19T10:00:00")
    c = out["checks"][0]
    assert c["status"] == "answered" and c["answer"] == answer and c["answered_at"] == "2026-12-19T10:00:00"
    assert out["checks"][1] == _TILE
    assert out["finish_analysis"] == _FINISH
    assert scan["checks"][0]["status"] == "unconfirmed"  # a copy: the stored JSON is replaced whole


@pytest.mark.parametrize("answer,kind", [("oboy", "oboy"), ("tile", "tile"), ("other", "other")])
def test_a_finish_answer_rewrites_that_wall(answer, kind):
    out = answer_check({"checks": [_TILE], "finish_analysis": _FINISH}, "tile_in_dry_room", "2", None, answer)
    w = out["finish_analysis"]["walls"]["2"]
    assert w["kind"] == kind and w["confidence"] == 0.9 and "unconfirmed" not in w
    assert ("tile_height_mm" in w) == (kind == "tile")
    assert w["color"] == "#DDDDDD"


def test_a_wrong_answer_or_code_is_a_value_error():
    scan = {"checks": [_WINDOW]}
    with pytest.raises(ValueError):
        answer_check(scan, "window_floor_to_ceiling", "1", "w1", "oboy")
    with pytest.raises(ValueError):
        answer_check(scan, "nope", "1", "w1", "window")


def test_a_check_the_scan_does_not_have_is_a_lookup_error():
    with pytest.raises(LookupError):
        answer_check({"checks": [_WINDOW]}, "window_floor_to_ceiling", "1", "other-id", "window")
    with pytest.raises(LookupError):
        answer_check({}, "tile_in_dry_room", "2", None, "oboy")


def test_a_frame_thumbnail_is_a_small_jpeg():
    small = frame_thumbnail(_jpeg())
    with Image.open(io.BytesIO(small)) as im:
        assert im.format == "JPEG" and max(im.size) == 640
    assert frame_thumbnail(b"not an image") is None


def test_each_check_gets_the_first_frame_of_its_wall():
    stored = []

    async def store(data: bytes) -> dict:
        stored.append(data)
        return {"frame_key": f"k{len(stored)}", "frame_url": f"http://x/k{len(stored)}"}

    other = {**_TILE, "target": {"type": "wall_finish", "wall_id": "9"}}
    images = [(_jpeg(), "image/jpeg"), (_jpeg(), "image/jpeg"), (_jpeg(), "image/jpeg")]
    out = asyncio.run(attach_frames([_WINDOW, _TILE, other], images, ["2", "1", "1"], store))
    assert out[0]["frame_url"] == "http://x/k1" and out[0]["frame_key"] == "k1"  # wall 1's first frame
    assert out[1]["frame_url"] == "http://x/k2"
    assert "frame_url" not in out[2]  # no frame of wall 9
    assert len(stored) == 2


def test_a_check_that_has_a_frame_keeps_it():
    store = AsyncMock()
    kept = {**_WINDOW, "frame_key": "old", "frame_url": "http://x/old"}
    out = asyncio.run(attach_frames([kept], [(_jpeg(), "image/jpeg")], ["1"], store))
    assert out[0]["frame_url"] == "http://x/old"
    store.assert_not_awaited()


# ── router ──────────────────────────────────────────────────────────────────
def _answer(client, room, **body):
    return client.post(_url(room, "checks/answer"), json=body)


def test_the_endpoint_saves_the_answer():
    room = _room(checks=[_WINDOW, _TILE], finish_analysis=_FINISH)
    client, db = _client(room)
    r = _answer(client, room, code="tile_in_dry_room", wall_id="2", answer="oboy")
    assert r.status_code == 200, r.text
    assert room.room_scan["checks"][1]["answer"] == "oboy"
    assert room.room_scan["finish_analysis"]["walls"]["2"]["kind"] == "oboy"
    assert r.json()["checks"] == room.room_scan["checks"]
    assert r.json()["finish_analysis"]["walls"]["2"]["kind"] == "oboy"
    db.refresh.assert_awaited()  # under the row lock: another writer's key is kept


def test_the_endpoint_refuses_a_wrong_answer_and_an_unknown_check():
    room = _room(checks=[_WINDOW])
    client, _ = _client(room)
    assert _answer(client, room, code="window_floor_to_ceiling", wall_id="1",
                   element_id="w1", answer="oboy").status_code == 422
    assert _answer(client, room, code="window_floor_to_ceiling", wall_id="1",
                   element_id="zz", answer="curtain").status_code == 404
    assert room.room_scan["checks"] == [_WINDOW]


def test_the_endpoint_needs_a_scan():
    room = _room(scan=False)
    client, _ = _client(room)
    assert _answer(client, room, code="tile_in_dry_room", wall_id="2", answer="oboy").status_code == 404


def test_frames_keep_a_thumbnail_for_each_checks_card():
    room = _room(checks=[{**_WINDOW, "target": {**_WINDOW["target"], "wall_id": "x"}}])
    from app.services.room_finish import captured_wall_ids
    ids = captured_wall_ids(room.room_scan["raw"], room.geometry)
    room.room_scan["checks"][0]["target"]["wall_id"] = ids[0]
    client, _ = _client(room)
    _, _, pa, pc = _patches()
    up = AsyncMock(return_value="ignored")
    jpg = _jpeg()
    with pa, pc, patch("app.routers.room_scan_review.upload_file", up):
        r = client.post(_url(room, "frames"), files=[("frames", ("f0.jpg", jpg, "image/jpeg"))],
                        data={"wall_indexes": json.dumps([0])})
    assert r.status_code == 200, r.text
    [c] = room.room_scan["checks"]
    assert c["frame_key"].startswith(f"room-scan-checks/{room.id}/") and c["frame_url"].endswith(c["frame_key"])
    data, key, ctype = up.await_args.args
    assert key == c["frame_key"] and ctype == "image/jpeg" and len(data) < len(jpg)


def test_frames_without_a_check_store_no_thumbnail():
    room = _room()
    client, _ = _client(room)
    _, _, pa, pc = _patches()
    up = AsyncMock()
    with pa, pc, patch("app.routers.room_scan_review.upload_file", up):
        r = client.post(_url(room, "frames"), files=_frames(1), data={"wall_indexes": "[0]"})
    assert r.status_code == 200, r.text
    up.assert_not_awaited()
