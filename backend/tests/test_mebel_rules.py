"""
The workshop rules a job is cut by. "Kesildi" stores their number in the transaction that marks the
job cut; from then on the owner's page and the workshop page draw it by them, however it is saved.
The number travels beside the project's data, never in it. The DB session is stubbed, as in
test_mebel.py; two requests at once are in test_mebel_save_guard_pg.py.
"""
import copy
import uuid
from datetime import datetime, timezone

import pytest

from tests.test_mebel import _Result, _as, _data, _db, _project, _user, client  # noqa: F401
from tests.test_mebel_workshop import _public

NOW = datetime(2026, 12, 31, 12, 0, tzinfo=timezone.utc)


def _with_new_settings():
    data = _data(hinge="right")
    data["defaults"]["drawerGrain"] = "vertical"
    data["defaults"]["slide"] = {"type": "roller11", "narrower": 25}
    data["cabinets"][0]["overrides"] = {"drawerGrain": "vertical", "shelfSetback": 30}
    return data


def _cut(client, project, **body):
    user = _user()
    project.user_id = user.id
    _as(user, _db(_Result(one=project), _Result(one=0)))
    return client.post(f"/api/v1/mebel/projects/{project.id}/cut", json={"used": [], "produced": [], **body})


def test_kesildi_stores_the_rules_the_page_drew_by(client):
    project = _project(uuid.uuid4(), data=_with_new_settings())
    before = copy.deepcopy(project.data)
    r = _cut(client, project, rules=2)
    assert r.status_code == 200, r.text
    assert project.cut_at is not None and project.data == {**before, "cutRules": 2}
    # beside the data, not in it: the page compares what it holds with what it is given
    assert r.json()["cut_rules"] == 2 and r.json()["data"] == before


def test_a_page_opened_before_the_rules_had_numbers(client):
    """It names none, and drew neither the grain of a drawer front nor the side of a door."""
    project = _project(uuid.uuid4(), data=_with_new_settings())
    r = _cut(client, project)
    assert r.status_code == 200, r.text
    assert r.json()["cut_at"] and r.json()["cut_rules"] is None
    left = r.json()["data"]
    assert "cutRules" not in project.data and project.data == left
    assert "drawerGrain" not in left["defaults"] and "hinge" not in left["cabinets"][0]
    assert left["cabinets"][0]["overrides"] == {"shelfSetback": 30}
    # nothing else is touched
    assert left["defaults"]["slide"] == {"type": "roller11", "narrower": 25}
    assert left["cabinets"][0]["width"] == 600


@pytest.mark.parametrize("rules", [0, -1, "yangi", 2.5])
def test_a_number_that_is_none_is_refused(client, rules):
    project = _project(uuid.uuid4())
    assert _cut(client, project, rules=rules).status_code == 422
    assert project.cut_at is None


@pytest.mark.parametrize("stored", [None, 2])
def test_a_save_after_kesildi_keeps_the_rules(client, stored):
    user = _user()
    data = {**_data(), **({} if stored is None else {"cutRules": stored})}
    row = _project(user.id, data=data, cut_at=NOW)
    _as(user, _db(_Result(one=row)))
    # whatever the page says of them in its data
    r = client.put(f"/api/v1/mebel/projects/{row.id}", json={"name": "x", "data": {**_data(width=700), "cutRules": 9}})
    assert r.status_code == 200, r.text
    assert row.data.get("cutRules") == stored and ("cutRules" in row.data) is (stored is not None)
    assert r.json()["cut_rules"] == stored and "cutRules" not in r.json()["data"]
    assert r.json()["data"]["cabinets"][0]["width"] == 700


def test_a_new_project_takes_no_rules_from_the_page(client):
    db = _db()
    _as(_user(), db)
    r = client.post("/api/v1/mebel/projects", json={"name": "Nusxa", "data": {**_data(), "cutRules": 1}})
    assert r.status_code == 201, r.text
    assert "cutRules" not in db.add.call_args.args[0].data
    assert r.json()["cut_rules"] is None and r.json()["cut_at"] is None


def test_the_owner_and_the_workshop_are_told_the_same(client):
    user = _user()
    for cut_at, stored in [(None, None), (NOW, None), (NOW, 2)]:
        row = _project(user.id, data={**_data(), **({"cutRules": stored} if stored else {})}, cut_at=cut_at, workshop_token="tok")
        _as(user, _db(_Result(one=row)))
        owner = client.get(f"/api/v1/mebel/projects/{row.id}").json()
        workshop = _public(client, _db(_Result(one=row)), "tok").json()
        assert (owner["cut_at"] is not None, owner["cut_rules"]) == (workshop["cut"], workshop["cut_rules"]) == (cut_at is not None, stored)
        assert "cutRules" not in owner["data"] and owner["data"] == workshop["data"]
        assert "cut_at" not in workshop


def test_the_hinge_side_is_accepted_and_never_stored_as_null(client):
    def stored(**cab):
        db = _db()
        _as(_user(), db)
        r = client.post("/api/v1/mebel/projects", json={"name": "x", "data": _data(**cab)})
        return r.status_code, db.add.call_args.args[0].data["cabinets"][0] if db.add.called else None

    assert stored(hinge="right")[1]["hinge"] == "right"
    for cab in ({}, {"hinge": None}):
        status, cabinet = stored(**cab)
        assert status == 201 and "hinge" not in cabinet
    assert stored(hinge="top")[0] == 422


@pytest.mark.parametrize("settings,status", [
    ({"slide": {"type": "ball45", "narrower": 24}}, 201),
    ({"slide": None}, 422), ({"slide": {"narrower": None}}, 422),
    ({"back": {"thickness": 3, "grooveWidth": 0}}, 201), ({"back": {"thickness": 3, "grooveWidth": None}}, 422),
])
def test_a_setting_the_editor_cannot_open_on_is_refused(client, settings, status):
    data = _data()
    data["defaults"].update(settings)
    _as(_user(), _db())
    assert client.post("/api/v1/mebel/projects", json={"name": "x", "data": data}).status_code == status
