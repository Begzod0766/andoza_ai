"""room-scan matches + review endpoints (mocked DB, no Postgres)."""
from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi.testclient import TestClient

from app.api.v1.deps import get_current_active_user
from app.database import get_db
from app.main import app
from app.models.room import Room
from app.models.room_state import RoomState

_OLD = json.loads((Path(__file__).parent / "fixtures" / "room_scan_old_room.json").read_text())


def _user():
    u = MagicMock()
    u.id = uuid.uuid4()
    u.is_active = True
    u.is_admin = False
    return u


def _room(scan=True) -> Room:
    return Room(
        id=uuid.uuid4(), apartment_id=uuid.uuid4(), name="Xona", room_type=_OLD["room_type"],
        ceiling_h=2.7, geometry=_OLD["geometry"], furniture_layout=[],
        room_scan=json.loads(json.dumps(_OLD["room_scan"])) if scan else None,
        updated_at=datetime.now(timezone.utc), deleted=False,
    )


class _Result:
    def __init__(self, value=None, rows=None):
        self._v, self._rows = value, rows or []

    def scalar_one_or_none(self):
        return self._v

    def scalars(self):
        return SimpleNamespace(all=lambda: self._rows)


def _furn(category, name, w, d, h=80, placement="pol"):
    return SimpleNamespace(
        id=uuid.uuid4(), name_uz=name, category=category, placement=placement,
        footprint_w=w, footprint_d=d, height_cm=h, price_uzs=1000, thumbnail_key="thumbs/x.png",
    )


def _client(*results):
    db = AsyncMock()
    db.execute = AsyncMock(side_effect=list(results))
    db.add = MagicMock()
    db.flush = AsyncMock()

    async def _get_db_override():
        yield db

    app.dependency_overrides[get_current_active_user] = _user
    app.dependency_overrides[get_db] = _get_db_override
    return TestClient(app), db


@pytest.fixture(autouse=True)
def _clear():
    yield
    app.dependency_overrides.clear()


def test_matches_lists_every_object_with_its_proposal():
    room = _room()
    rows = [_furn("divan", "Divan", 200, 90)]
    c, _ = _client(_Result(room), _Result(rows=rows))
    r = c.get(f"/api/v1/rooms/{room.id}/room-scan/matches")
    assert r.status_code == 200
    body = r.json()
    assert body["review_done"] is False
    assert len(body["items"]) == len(room.room_scan["objects"])
    sofa = next(i for i in body["items"] if i["category"] == "sofa")
    assert sofa["match"]["name"] == "Divan"
    assert sofa["match"]["thumbnail_url"]
    assert "thumbnail_key" not in sofa["match"]
    assert set(sofa["match"]) == {"furniture_id", "name", "category", "placement", "footprint_w",
                                  "footprint_d", "height_cm", "price_uzs", "thumbnail_url"}


def test_matches_404_without_a_scan():
    room = _room(scan=False)
    c, _ = _client(_Result(room))
    assert c.get(f"/api/v1/rooms/{room.id}/room-scan/matches").status_code == 404


def test_review_marks_done():
    room = _room()
    old = room.room_scan
    c, _ = _client(_Result(room))
    r = c.post(f"/api/v1/rooms/{room.id}/room-scan/review", json={"imported": False})
    assert r.status_code == 200
    assert room.room_scan["review_done"] is True
    assert room.room_scan is not old
    assert len(room.room_scan["objects"]) == len(old["objects"])


def test_import_sets_tayyor_when_no_stage_row():
    room = _room()
    c, db = _client(_Result(room), _Result(None))
    r = c.post(f"/api/v1/rooms/{room.id}/room-scan/review", json={"imported": True})
    assert r.json() == {"review_done": True, "stage": "tayyor"}
    added = db.add.call_args.args[0]
    assert isinstance(added, RoomState) and added.current_state == "tayyor" and added.room_id == room.id


def test_import_leaves_an_existing_stage_alone():
    room = _room()
    row = RoomState(room_id=room.id, current_state="xom")
    c, db = _client(_Result(room), _Result(row))
    r = c.post(f"/api/v1/rooms/{room.id}/room-scan/review", json={"imported": True})
    assert r.json() == {"review_done": True, "stage": "xom"}
    assert row.current_state == "xom"
    db.add.assert_not_called()


def test_later_without_import_sets_no_stage():
    room = _room()
    c, db = _client(_Result(room))
    r = c.post(f"/api/v1/rooms/{room.id}/room-scan/review", json={"imported": False})
    assert r.json() == {"review_done": True, "stage": None}
    db.add.assert_not_called()


def test_matches_join_desk_rows_and_retype_chairs_in_the_classroom():
    cls = json.loads((Path(__file__).parent / "fixtures" / "room_scan_classroom.json").read_text())
    room = _room()
    room.geometry = cls["geometry"]
    room.room_scan = {"objects": cls["objects"], "finish_analysis": {"chair_kind": "visitor"}}
    rows = [_furn("stul", "Stul", 45, 50, 85), _furn("stol", "Stol", 140, 70, 75)]
    c, _ = _client(_Result(room), _Result(rows=rows))
    body = c.get(f"/api/v1/rooms/{room.id}/room-scan/matches").json()
    tables = [i for i in body["items"] if i["category"] == "table"]
    assert len(tables) == 2 and sorted(len(t["merged_from"]) for t in tables) == [2, 3]
    chairs = [i for i in body["items"] if i["category"] == "chair"]
    assert sorted(i["label"] for i in chairs) == ["Mehmon stuli"] * 7 + ["Ofis stuli"]
    assert len(body["items"]) == len(cls["objects"]) - 3
