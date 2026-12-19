"""room-scan /frames, /photos, /finish-review endpoints (mocked DB, mocked analysis)."""
from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from app.api.v1.deps import get_current_active_user
from app.database import get_db
from app.main import app
from app.models.room import Room
from app.schemas.room_scan import parse_captured_room
from app.services.llm import BudgetExceededError
from app.services.room_finish import captured_wall_ids
from app.services.room_scan_converter import convert_captured_room

_FIX = Path(__file__).parent / "fixtures"
_JPG = b"\xff\xd8\xff\xe0" + b"0" * 100
_RESULT = {"walls": {"ALL": {"kind": "paint", "color": "#AABBCC", "confidence": 0.9}}, "floor": None}


def _user():
    u = MagicMock()
    u.id = uuid.uuid4()
    u.is_active = True
    u.is_admin = False
    return u


def _room(scan=True, with_raw=True, **extra) -> Room:
    conv = convert_captured_room(
        parse_captured_room(json.loads((_FIX / "captured_room_rect.json").read_text())))
    rs = None
    if scan:
        rs = {"raw": conv.raw if with_raw else {}, "objects": [], **extra}
    return Room(
        id=uuid.uuid4(), apartment_id=uuid.uuid4(), name="Xona", room_type="living",
        ceiling_h=2.7, geometry=conv.geometry.model_dump(), furniture_layout=[],
        room_scan=rs, updated_at=datetime.now(timezone.utc), deleted=False,
    )


class _Result:
    def __init__(self, v):
        self._v = v

    def scalar_one_or_none(self):
        return self._v


def _client(room):
    db = AsyncMock()
    db.execute = AsyncMock(return_value=_Result(room))
    db.add = MagicMock()
    db.flush = AsyncMock()
    db.commit = AsyncMock()

    async def _get_db_override():
        yield db

    app.dependency_overrides[get_current_active_user] = _user
    app.dependency_overrides[get_db] = _get_db_override
    return TestClient(app), db


@pytest.fixture(autouse=True)
def _clear():
    yield
    app.dependency_overrides.clear()


def _photos(n, data=_JPG, ctype="image/jpeg"):
    return [("photos", (f"p{i}.jpg", data, ctype)) for i in range(n)]


def _frames(n, ctype="image/jpeg"):
    return [("frames", (f"f{i}.jpg", _JPG, ctype)) for i in range(n)]


def _patches(analyze=None, charge=None):
    a = analyze or AsyncMock(return_value=_RESULT)
    c = charge or AsyncMock()
    return a, c, patch("app.routers.room_scan_review.analyze_finish", a), \
        patch("app.routers.room_scan_review.charge_finish", c)


def _url(room, tail):
    return f"/api/v1/rooms/{room.id}/room-scan/{tail}"


def test_photos_writes_room_level_analysis():
    room = _room()
    client, db = _client(room)
    a, c, pa, pc = _patches()
    with pa, pc:
        r = client.post(_url(room, "photos"), files=_photos(3))
    assert r.status_code == 200, r.text
    assert r.json() == {"finish_analysis": _RESULT, "finish_review_done": False}
    c.assert_awaited_once()
    kw = a.await_args.kwargs
    assert kw["source"] == "photos" and kw["wall_ids"] is None and len(kw["images"]) == 3
    assert room.room_scan["finish_analysis"] == _RESULT
    assert room.room_scan["finish_status"] == "done"
    assert db.commit.await_count >= 2


@pytest.mark.parametrize("n", [2, 7])
def test_photos_needs_3_to_6(n):
    room = _room()
    client, _ = _client(room)
    a, c, pa, pc = _patches()
    with pa, pc:
        r = client.post(_url(room, "photos"), files=_photos(n))
    assert r.status_code == 422
    c.assert_not_awaited()
    a.assert_not_awaited()


def test_photos_rejects_big_and_wrong_type():
    room = _room()
    client, _ = _client(room)
    a, c, pa, pc = _patches()
    with pa, pc:
        big = client.post(_url(room, "photos"), files=_photos(3, data=b"0" * (3 * 1024 * 1024 + 1)))
        bad = client.post(_url(room, "photos"), files=_photos(3, ctype="image/gif"))
    assert big.status_code == 413
    assert bad.status_code == 415
    c.assert_not_awaited()


def test_frames_maps_indexes_to_wall_ids():
    room = _room()
    ids = captured_wall_ids(room.room_scan["raw"], room.geometry)
    assert len(ids) >= 2
    client, _ = _client(room)
    a, c, pa, pc = _patches()
    with pa, pc:
        r = client.post(_url(room, "frames"), files=_frames(3),
                        data={"wall_indexes": json.dumps([1, 0, 1])})
    assert r.status_code == 200, r.text
    kw = a.await_args.kwargs
    assert kw["source"] == "scan_frames"
    assert kw["wall_ids"] == [ids[1], ids[0], ids[1]]
    assert kw["room_type"] == "living"  # the wall calls are told the room's type
    assert room.room_scan["finish_analysis"] == _RESULT


def test_frames_rejects_bad_index_and_mismatch():
    room = _room()
    n = len(room.room_scan["raw"]["captured"]["walls"])
    client, _ = _client(room)
    a, c, pa, pc = _patches()
    with pa, pc:
        cases = [
            ("[0,1]", 3), (f"[0,0,{n}]", 3), ("[0,-1,0]", 3), ("nope", 3),
            ("[0,0,0]", 3),  # >2 per wall
        ]
        for idx, k in cases:
            r = client.post(_url(room, "frames"), files=_frames(k), data={"wall_indexes": idx})
            assert r.status_code == 422, (idx, r.text)
    c.assert_not_awaited()


def test_frames_without_raw_is_422():
    room = _room(with_raw=False)
    client, _ = _client(room)
    a, c, pa, pc = _patches()
    with pa, pc:
        r = client.post(_url(room, "frames"), files=_frames(1), data={"wall_indexes": "[0]"})
    assert r.status_code == 422
    c.assert_not_awaited()


def test_frames_without_scan_is_404():
    room = _room(scan=False)
    client, _ = _client(room)
    r = client.post(_url(room, "frames"), files=_frames(1), data={"wall_indexes": "[0]"})
    assert r.status_code == 404


def test_over_limit_is_429_with_uzbek_message():
    room = _room()
    client, _ = _client(room)
    exc = BudgetExceededError()
    a, c, pa, pc = _patches(charge=AsyncMock(side_effect=exc))
    with pa, pc:
        r = client.post(_url(room, "photos"), files=_photos(3))
    assert r.status_code == 429
    assert r.json()["detail"] == str(exc)
    a.assert_not_awaited()


def test_model_failure_is_502_and_status_failed():
    room = _room()
    client, db = _client(room)
    a, c, pa, pc = _patches(analyze=AsyncMock(side_effect=RuntimeError("boom")))
    with pa, pc:
        r = client.post(_url(room, "photos"), files=_photos(3))
    assert r.status_code == 502
    assert r.json()["detail"] == "Tahlil qilib bo'lmadi, keyinroq urinib ko'ring"
    assert room.room_scan["finish_status"] == "failed"
    assert "finish_analysis" not in room.room_scan
    db.commit.assert_awaited()


def test_finish_review_sets_flag():
    room = _room()
    client, db = _client(room)
    r = client.post(_url(room, "finish-review"))
    assert r.status_code == 200
    assert r.json() == {"finish_review_done": True}
    assert room.room_scan["finish_review_done"] is True
    assert _client(_room(scan=False))[0].post(_url(_room(scan=False), "finish-review")).status_code == 404


def test_new_analysis_reopens_review():
    room = _room(finish_review_done=True)
    client, _ = _client(room)
    a, c, pa, pc = _patches()
    with pa, pc:
        r = client.post(_url(room, "photos"), files=_photos(3))
    assert r.status_code == 200
    assert room.room_scan["finish_review_done"] is False


@pytest.mark.parametrize("fail", [False, True])
def test_concurrent_glb_write_is_not_lost(fail):
    room = _room()
    client, db = _client(room)

    async def _refresh(obj, **_kw):
        # the Celery GLB task wrote while the model call ran
        obj.room_scan = {**obj.room_scan, "glb_path": "x.glb"}

    db.refresh = AsyncMock(side_effect=_refresh)
    a, c, pa, pc = _patches(analyze=AsyncMock(side_effect=RuntimeError("x")) if fail else None)
    with pa, pc:
        client.post(_url(room, "photos"), files=_photos(3))
    assert room.room_scan["glb_path"] == "x.glb"
    assert ("finish_status" in room.room_scan) and (
        room.room_scan["finish_status"] == ("failed" if fail else "done"))
    assert ("finish_analysis" in room.room_scan) is (not fail)


@pytest.mark.parametrize("tail,body,other,mine", [
    ("finish-review", None, "review_done", "finish_review_done"),
    ("review", {"imported": False}, "finish_review_done", "review_done"),
])
def test_review_flags_lock_the_row_and_keep_the_other_flag(tail, body, other, mine):
    room = _room()
    client, db = _client(room)
    calls = []

    async def _refresh(obj, **kw):
        calls.append(kw)
        # the other answer, sent at the same moment, committed its flag first
        obj.room_scan = {**obj.room_scan, other: True}

    db.refresh = AsyncMock(side_effect=_refresh)
    r = client.post(_url(room, tail), json=body) if body is not None else client.post(_url(room, tail))
    assert r.status_code == 200
    assert calls == [{"with_for_update": True}]
    assert room.room_scan[other] is True and room.room_scan[mine] is True


# ── floor and ceiling frames (2026-12-11) ──────────────────────────────────
def _surface_frames(n):
    return [("surface_frames", (f"s{i}.jpg", _JPG + bytes([i]), "image/jpeg")) for i in range(n)]


def test_frames_pass_floor_and_ceiling_frames_with_their_kind():
    room = _room()
    ids = captured_wall_ids(room.room_scan["raw"], room.geometry)
    client, _ = _client(room)
    a, c, pa, pc = _patches()
    with pa, pc:
        r = client.post(_url(room, "frames"), files=_frames(2) + _surface_frames(3),
                        data={"wall_indexes": "[0,1]",
                              "surfaces": json.dumps(["floor", "ceiling", "floor"])})
    assert r.status_code == 200, r.text
    kw = a.await_args.kwargs
    assert kw["wall_ids"] == [ids[0], ids[1]]
    assert [(k, t) for _, t, k in kw["surface_images"]] == [
        ("floor", "image/jpeg"), ("ceiling", "image/jpeg"), ("floor", "image/jpeg")]
    assert kw["surface_images"][1][0] == _JPG + bytes([1])


def test_old_clients_send_no_surface_frames():
    room = _room()
    client, _ = _client(room)
    a, c, pa, pc = _patches()
    with pa, pc:
        r = client.post(_url(room, "frames"), files=_frames(1), data={"wall_indexes": "[0]"})
    assert r.status_code == 200, r.text
    assert a.await_args.kwargs["surface_images"] == []


def test_floor_and_ceiling_frames_alone_are_enough():
    room = _room()
    client, _ = _client(room)
    a, c, pa, pc = _patches()
    with pa, pc:
        r = client.post(_url(room, "frames"), files=_surface_frames(2),
                        data={"surfaces": '["floor","ceiling"]'})
    assert r.status_code == 200, r.text
    assert a.await_args.kwargs["wall_ids"] == []
    assert len(a.await_args.kwargs["surface_images"]) == 2


def test_frames_rejects_bad_surfaces():
    room = _room()
    client, _ = _client(room)
    a, c, pa, pc = _patches()
    with pa, pc:
        cases = [
            ('["floor"]', 2),                       # count mismatch
            ('["floor","wall"]', 2),                 # unknown kind
            ('["floor","floor","floor"]', 3),        # > 2 of one kind
            ("nope", 1),
            (None, 1),                               # files without kinds
        ]
        for kinds, k in cases:
            data = {"wall_indexes": "[0]"}
            if kinds is not None:
                data["surfaces"] = kinds
            r = client.post(_url(room, "frames"), files=_frames(1) + _surface_frames(k), data=data)
            assert r.status_code == 422, (kinds, r.text)
        r = client.post(_url(room, "frames"), data={"wall_indexes": "[]"})
        assert r.status_code == 422, r.text
    c.assert_not_awaited()


def test_frames_store_mural_crops_under_the_room_in_our_storage():
    """analyze_finish gets a store that writes to our storage (never a link elsewhere)."""
    room = _room()
    client, _ = _client(room)
    a, c, pa, pc = _patches()
    up = AsyncMock(return_value="ignored")
    with pa, pc, patch("app.routers.room_scan_review.upload_file", up):
        r = client.post(_url(room, "frames"), files=_frames(1), data={"wall_indexes": "[0]"})
        assert r.status_code == 200, r.text
        store = a.await_args.kwargs["store_image"]
        import asyncio
        out = asyncio.run(store(b"\xff\xd8crop"))
    key = out["image_key"]
    assert key.startswith(f"room-scan-murals/{room.id}/") and key.endswith(".jpg")
    assert up.await_args.args == (b"\xff\xd8crop", key, "image/jpeg")
    assert out["image_url"].endswith(key) and out["image_url"].startswith("http")


def test_frames_store_the_equipment_boxes_placed_in_the_room():
    room = _room()
    wall = str(room.geometry["walls"][0]["id"])
    result = {**_RESULT, "objects": [
        {"type": "whiteboard", "count": 1, "mount": "wall", "x": 0.5, "confidence": 0.9, "wall_id": wall},
        {"type": "monitor", "count": 3, "mount": "desk", "x": 0.5, "confidence": 0.9, "wall_id": wall},
    ], "chair_kind": "visitor"}
    client, _ = _client(room)
    _, _, pa, pc = _patches(analyze=AsyncMock(return_value=result))
    n = len(room.room_scan["raw"]["captured"]["walls"])
    with pa, pc:
        r = client.post(_url(room, "frames"), files=_frames(n), data={"wall_indexes": json.dumps(list(range(n)))})
    assert r.status_code == 200, r.text
    eq = room.room_scan["finish_analysis"]["equipment"]
    assert sorted(b["type"] for b in eq) == ["desk"] + ["monitor"] * 3 + ["whiteboard"]  # no table scanned: a desk is drawn
    assert all({"x", "y", "width", "depth", "height", "elevation", "rotation", "label"} <= set(b) for b in eq)
    assert r.json()["finish_analysis"]["chair_kind"] == "visitor"


def test_frames_never_analysed_for_a_simple_scan():
    """«Oddiy» skan: no AI finish analysis, whatever the client sends (2026-12-12)."""
    room = _room(mode="simple")
    client, _ = _client(room)
    a, c, pa, pc = _patches()
    with pa, pc:
        r = client.post(_url(room, "frames"), files=_frames(2),
                        data={"wall_indexes": json.dumps([0, 1])})
    assert r.status_code == 409
    a.assert_not_awaited()
    c.assert_not_awaited()
    assert "finish_status" not in room.room_scan


def test_frames_still_analysed_for_a_real_scan():
    room = _room(mode="real")
    client, _ = _client(room)
    a, c, pa, pc = _patches()
    with pa, pc:
        r = client.post(_url(room, "frames"), files=_frames(1),
                        data={"wall_indexes": json.dumps([0])})
    assert r.status_code == 200, r.text
    a.assert_awaited_once()


def _f6bae692_finish() -> dict:
    """The real living room f6bae692 (2026-12-18): marble-look wallpaper read as tile on wall 2."""
    fix = json.loads((_FIX / "room_scan_f6bae692.json").read_text())
    return {k: v for k, v in fix["room_scan"]["finish_analysis"].items() if k != "equipment"}


def test_tile_in_a_living_room_is_kept_unconfirmed():
    window = {"code": "window_floor_to_ceiling", "stage": "geometry", "status": "unconfirmed"}
    room = _room(checks=[window])
    room.room_type = "mehmonxona"
    client, _ = _client(room)
    a, c, pa, pc = _patches(analyze=AsyncMock(return_value=_f6bae692_finish()))
    with pa, pc:
        r = client.post(_url(room, "frames"), files=_frames(1),
                        data={"wall_indexes": json.dumps([0])})
    assert r.status_code == 200, r.text
    checks = room.room_scan["checks"]
    assert [x["code"] for x in checks] == ["window_floor_to_ceiling", "tile_in_dry_room"]
    assert checks[1]["target"] == {"type": "wall_finish", "wall_id": "2"}
    wall = room.room_scan["finish_analysis"]["walls"]["2"]
    assert wall["unconfirmed"] is True and wall["confidence"] < 0.5
    # the answer the app gets is the guarded one: the Studio does not pre-tick the tile
    assert r.json()["finish_analysis"]["walls"]["2"]["confidence"] < 0.5
    assert "unconfirmed" not in room.room_scan["finish_analysis"]["walls"]["0"]


def test_tile_in_a_bathroom_is_normal():
    room = _room()
    room.room_type = "hammom"
    client, _ = _client(room)
    a, c, pa, pc = _patches(analyze=AsyncMock(return_value=_f6bae692_finish()))
    with pa, pc:
        r = client.post(_url(room, "frames"), files=_frames(1),
                        data={"wall_indexes": json.dumps([0])})
    assert r.status_code == 200, r.text
    assert room.room_scan["checks"] == []
    assert room.room_scan["finish_analysis"]["walls"]["2"]["confidence"] == 0.9


def test_the_office_rescan_finish_refines_the_curtain_check_and_puts_the_pc_on_the_table():
    """The office daa356c3 (2026-12-19) as prod answered it: a radiator under the curtain-wide window,
    a monitor and a PC on wall 0 that stood on the conference table."""
    from app.services.room_scan_checks import opening_checks

    fix = json.loads((_FIX / "room_scan_daa356c3.json").read_text())
    scan = {k: v for k, v in fix["room_scan"].items() if k not in ("finish_analysis", "checks")}
    room = Room(
        id=uuid.uuid4(), apartment_id=uuid.uuid4(), name="Ofis", room_type="ofis",
        ceiling_h=fix["ceiling_h"], geometry=fix["geometry"], furniture_layout=[],
        room_scan={**scan, "checks": opening_checks(fix["geometry"], fix["ceiling_h"])},
        updated_at=datetime.now(timezone.utc), deleted=False,
    )
    result = {k: v for k, v in fix["room_scan"]["finish_analysis"].items() if k != "equipment"}
    client, _ = _client(room)
    _, _, pa, pc = _patches(analyze=AsyncMock(return_value=result))
    n = len(scan["raw"]["captured"]["walls"])
    with pa, pc:
        r = client.post(_url(room, "frames"), files=_frames(n), data={"wall_indexes": json.dumps(list(range(n)))})
    assert r.status_code == 200, r.text
    [check] = room.room_scan["checks"]              # the curtain check, no second one for the sill
    assert check["stage"] == "geometry" and check["hint"] == "curtain"
    assert check["values"]["radiator_top_m"] > 0
    assert check["values"]["window_guess"]["sill_m"] == pytest.approx(0.8)
    eq = room.room_scan["finish_analysis"]["equipment"]
    assert not any(b["type"] == "desk" for b in eq)
    assert sorted(b["type"] for b in eq) == ["monitor", "pc", "radiator"]
