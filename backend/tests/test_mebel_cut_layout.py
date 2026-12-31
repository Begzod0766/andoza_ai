"""
The layout a job was sawn by. "Kesildi" stores the one on the page in the transaction that marks the
job cut; the owner's page goes on showing it, however the project is saved (audit 2026-12-31,
cutting-1). It is large, and the owner's alone: the list and the workshop page do not get it. The DB
session is stubbed, as in test_mebel.py; the same against Postgres is in test_mebel_save_guard_pg.py.
"""
import copy
import uuid
from datetime import datetime, timezone

import pytest

from app.schemas.mebel import MAX_CUT_LAYOUT_BYTES
from tests.test_mebel import _Result, _as, _data, _db, _project, _user, client  # noqa: F401
from tests.test_mebel_rules import _cut
from tests.test_mebel_workshop import _public

NOW = datetime(2027, 1, 1, 12, 0, tzinfo=timezone.utc)
OFFCUT = str(uuid.uuid4())
LAYOUT = [{
    "material": "board", "materialId": None, "thickness": 18, "sheet": {"length": 2800, "width": 2070}, "trim": 10,
    "utilization": 0.41, "unplaced": [],
    "sheets": [{
        "size": {"length": 2000, "width": 1200}, "stockId": OFFCUT, "utilization": 0.41,
        "placements": [{"partId": "M1-01", "x": 0, "y": 0, "length": 719.6, "width": 554, "rotated": False}],
        "cuts": [{"x1": 0, "y1": 554, "x2": 2000, "y2": 554, "order": 1, "direction": "along", "offset": 554}],
        "offcuts": [{"x": 0, "y": 558, "length": 2000, "width": 642}],
    }],
}]


def test_kesildi_stores_the_layout_beside_the_data(client):
    project = _project(uuid.uuid4())
    before = copy.deepcopy(project.data)
    r = _cut(client, project, rules=2, layout=LAYOUT)
    assert r.status_code == 200, r.text
    assert project.cut_at is not None and project.data == {**before, "cutRules": 2, "cutLayout": LAYOUT}
    assert r.json()["cut_layout"] == LAYOUT and r.json()["data"] == before


def test_a_job_cut_with_no_layout_has_none(client):
    project = _project(uuid.uuid4())
    r = _cut(client, project, rules=2)
    assert r.status_code == 200, r.text
    assert "cutLayout" not in project.data and r.json()["cut_layout"] is None


def _too_large():
    row = LAYOUT[0]["sheets"][0]["placements"][0]
    return [{**LAYOUT[0], "sheets": [{**LAYOUT[0]["sheets"][0], "placements": [row] * (MAX_CUT_LAYOUT_BYTES // 60)}]}]


@pytest.mark.parametrize("layout", [None, [], "yo'q", [1, 2], {"board": 1}, _too_large()], ids=["null", "empty", "text", "numbers", "object", "too large"])
def test_a_layout_that_cannot_be_kept_does_not_stop_kesildi(client, layout):
    project = _project(uuid.uuid4())
    r = _cut(client, project, rules=2, layout=layout)
    assert r.status_code == 200, r.text
    assert project.cut_at is not None and project.data["cutRules"] == 2
    assert "cutLayout" not in project.data and r.json()["cut_layout"] is None


def test_a_layout_with_a_number_that_is_none_is_not_kept(client):
    # Python reads NaN in a request body; the database and the page do not
    user = _user()
    project = _project(user.id)
    _as(user, _db(_Result(one=project), _Result(one=0)))
    r = client.post(f"/api/v1/mebel/projects/{project.id}/cut", content='{"rules": 2, "layout": [{"utilization": NaN}]}',
                    headers={"Content-Type": "application/json"})
    assert r.status_code == 200, r.text
    assert "cutLayout" not in project.data


@pytest.mark.parametrize("stored", [None, LAYOUT])
def test_a_save_after_kesildi_keeps_the_layout(client, stored):
    """The page's own save, a rename, a restored draft, a save by a page that knows of no layout."""
    user = _user()
    row = _project(user.id, data={**_data(), "cutRules": 2, **({"cutLayout": stored} if stored else {})}, cut_at=NOW)
    _as(user, _db(_Result(one=row)))
    # whatever the page says of it in its data
    r = client.put(f"/api/v1/mebel/projects/{row.id}", json={"name": "Yangi nom", "data": {**_data(width=700), "cutLayout": [{"x": 1}]}})
    assert r.status_code == 200, r.text
    assert row.data.get("cutLayout") == stored and row.data["cutRules"] == 2
    assert r.json()["cut_layout"] == stored and "cutLayout" not in r.json()["data"]
    assert r.json()["data"]["cabinets"][0]["width"] == 700


def test_a_copy_carries_none(client):
    db = _db()
    _as(_user(), db)
    r = client.post("/api/v1/mebel/projects", json={"name": "Nusxa", "data": {**_data(), "cutLayout": LAYOUT}})
    assert r.status_code == 201, r.text
    assert "cutLayout" not in db.add.call_args.args[0].data
    assert r.json()["cut_layout"] is None


def test_only_the_owners_project_answers_with_it(client):
    user = _user()
    row = _project(user.id, data={**_data(), "cutRules": 2, "cutLayout": LAYOUT}, cut_at=NOW, workshop_token="tok")
    _as(user, _db(_Result(one=row)))
    owner = client.get(f"/api/v1/mebel/projects/{row.id}").json()
    assert owner["cut_layout"] == LAYOUT and "cutLayout" not in owner["data"]
    _as(user, _db(_Result(many=[row])))
    listed = client.get("/api/v1/mebel/projects")
    workshop = _public(client, _db(_Result(one=row)), "tok")
    for answer in (listed, workshop):
        assert answer.status_code == 200, answer.text
        assert OFFCUT not in answer.text and "layout" not in answer.text.lower()
    assert listed.json()[0]["cabinets"] == 1


def test_the_list_leaves_the_layouts_in_the_database(client):
    from sqlalchemy.dialects import postgresql

    db = _db(_Result(many=[]))
    _as(_user(), db)
    assert client.get("/api/v1/mebel/projects").json() == []
    sql = db.execute.await_args.args[0].compile(dialect=postgresql.dialect())
    assert "furniture_projects.data - " in str(sql) and "cutLayout" in sql.params.values()
