"""PUT /mebel/projects/{id} with expected_updated_at: a save made on an older copy than the server
holds is refused (409) and writes nothing, so two devices do not wipe each other's work (audit
2026-12-31, editor-6). Without the field nothing changes: a page opened before this keeps saving.

The settings a project may not hold are here too (server-10): a null section or a number that is not
one left the editor blank when the project was opened."""
import json
import uuid
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.dialects import postgresql

from app.main import app
from tests.test_mebel import _Result, _as, _data, _db, _project, _user

STORED = datetime(2026, 12, 29, 9, 30, 15, 123456, tzinfo=timezone.utc)


@pytest.fixture
def client():
    yield TestClient(app)
    app.dependency_overrides.clear()


def _put(client, stamp=None, *, language="uz"):
    user = _user()
    mine = _project(user.id, updated_at=STORED)
    db = _db(_Result(one=mine))
    _as(user, db)
    body = {"name": "Yangi", "data": _data(width=800)}
    if stamp is not None:
        body["expected_updated_at"] = stamp
    r = client.put(f"/api/v1/mebel/projects/{mine.id}", json=body, headers={"Accept-Language": language})
    return r, mine, db


@pytest.mark.parametrize("stamp", [
    STORED.isoformat(), "2026-12-29T09:30:15.123456Z", "2026-12-29T14:30:15.123456+05:00", "2026-12-29T09:30:15.123456",
])
def test_a_save_on_the_current_copy_is_written(client, stamp):
    r, mine, _ = _put(client, stamp)
    assert r.status_code == 200, r.text
    assert mine.name == "Yangi" and mine.data["cabinets"][0]["width"] == 800
    # what the next save has to name
    assert datetime.fromisoformat(r.json()["updated_at"]) == mine.updated_at > STORED


def test_a_save_on_an_older_copy_is_409_and_writes_nothing(client):
    r, mine, db = _put(client, "2026-12-29T09:30:15.123455Z")
    assert r.status_code == 409
    assert mine.name == "Oshxona" and mine.data["cabinets"][0]["width"] == 600 and mine.updated_at == STORED
    db.flush.assert_not_awaited()


@pytest.mark.parametrize("language,text", [
    ("uz", "Loyiha boshqa joyda o'zgartirilgan. Saqlashdan oldin qayta yuklang."),
    ("ru", "Проект был изменён в другом месте. Перезагрузите его перед сохранением."),
    ("en", "The project was changed elsewhere. Reload it before saving."),
])
def test_the_refusal_is_in_the_apps_language(client, language, text):
    r, _, _ = _put(client, "2026-12-28T00:00:00Z", language=language)
    assert r.json()["detail"] == text


def test_a_page_that_sends_no_stamp_saves_as_before(client):
    r, mine, _ = _put(client)
    assert r.status_code == 200 and mine.name == "Yangi"


@pytest.mark.parametrize("guarded", [False, True])
def test_the_row_is_locked_while_it_is_replaced(client, guarded):
    """With a stamp or without: a "Kesildi" landing in between would lose the rules it was cut by."""
    _, _, db = _put(client, STORED.isoformat() if guarded else None)
    sql = str(db.execute.await_args_list[0].args[0].compile(dialect=postgresql.dialect()))
    assert "FOR UPDATE" in sql


# --- settings that would leave the editor blank ------------------------------------------------

def _post(client, data):
    db = _db()
    _as(_user(), db)
    # json.dumps writes NaN and Infinity as they are, as a careless client would
    r = client.post("/api/v1/mebel/projects", content=json.dumps({"name": "x", "data": data}),
                    headers={"Content-Type": "application/json"})
    return r, (db.add.call_args.args[0].data if db.add.called else None)


def _with(**defaults):
    data = _data()
    data["defaults"].update(defaults)
    return data


FULL = {
    "board": {"materialId": None, "thickness": 18},
    "back": {"kind": "hdf_nailed", "materialId": None, "thickness": 4, "grooveDepth": 8, "grooveOffset": 16},
    "bottomJoint": "between_sides",
    "edge": {"visible": {"materialId": None, "thickness": 2, "width": 22},
             "hidden": {"materialId": None, "thickness": 0.4, "width": 19}, "premilled": False},
    "sheet": {"length": 2800, "width": 2070}, "railDepth": 100, "shelfSetback": 20, "shelfGap": 1, "backGap": 1,
    "edgeAllowance": 50, "edgeWaste": 0.1, "sheetWaste": 0.15, "kerf": 4, "trim": 10, "useOffcuts": True,
    "facade": {"kind": "ldsp", "materialId": None, "thickness": 18, "gap": 2},
}


def test_what_the_website_sends_is_stored_as_it_is(client):
    r, stored = _post(client, _with(**FULL))
    assert r.status_code == 201, r.text
    assert stored["defaults"] == FULL


@pytest.mark.parametrize("defaults", [
    {"sheet": None}, {"edge": None}, {"board": None}, {"back": None}, {"facade": None},
    {"edge": {"visible": None, "hidden": FULL["edge"]["hidden"]}},
    {"edge": []}, {"board": "18"},
    {"board": {"materialId": None, "thickness": None}}, {"facade": {**FULL["facade"], "gap": None}},
    {"back": {**FULL["back"], "grooveDepth": "8"}},
    {"kerf": None}, {"trim": "10"}, {"railDepth": None}, {"kerf": -1}, {"kerf": True},
])
def test_refuses_a_setting_that_breaks_the_page(client, defaults):
    r, stored = _post(client, _with(**defaults))
    assert r.status_code == 422, (defaults, stored)


def test_one_edge_band_may_be_left_out(client):
    """A cabinet's own settings name only what differs; the editor puts the rest in."""
    one = {"edge": {"visible": FULL["edge"]["visible"]}}
    assert _post(client, _data(overrides=one))[0].status_code == 201
    assert _post(client, _with(**one))[0].status_code == 201


# 10**400 is a JSON number the page reads as Infinity
@pytest.mark.parametrize("bad", [float("nan"), float("inf"), float("-inf"), 10**400])
def test_refuses_a_number_that_is_not_one_wherever_it_is(client, bad):
    for data in (_with(kerf=bad), _with(yangi_sozlama={"ichida": [bad]}), _data(position={"x": bad, "z": 0})):
        r, _ = _post(client, data)
        assert r.status_code == 422, r.text


@pytest.mark.parametrize("position", [None, "0", {"x": None, "z": 0}, {}])
def test_refuses_a_cabinet_with_no_place(client, position):
    r, _ = _post(client, _data(position=position))
    assert r.status_code == 422


@pytest.mark.parametrize("overrides", [{"edge": None}, {"board": {"thickness": None}}, []])
def test_a_cabinets_own_settings_are_checked_too(client, overrides):
    assert _post(client, _data(overrides=overrides))[0].status_code == 422


def test_a_missing_setting_stays_missing_not_null(client):
    """The server wrote "sheet": null for a project sent without one, and that null broke the page:
    a key left out gets its default in the editor."""
    r, stored = _post(client, _data())
    assert r.status_code == 201
    assert stored["defaults"] == {"board": {"thickness": 18}}
    assert "overrides" not in stored["cabinets"][0]


@pytest.mark.parametrize("defaults", [{"sheet": None, "edge": None}, {}, {"sheet": {"length": 2800, "width": 2070}, "kerf": None}])
def test_a_project_already_stored_with_them_still_opens(client, defaults):
    user = _user()
    mine = _project(user.id, data={**_data(), "defaults": defaults})
    _as(user, _db(_Result(one=mine)))
    r = client.get(f"/api/v1/mebel/projects/{mine.id}")
    assert r.status_code == 200 and r.json()["data"]["defaults"] == defaults
