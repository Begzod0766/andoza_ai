"""
Mebel offcut stock: the caller's offcuts, and "Kesildi" moving the offcuts a
job used out and the ones it leaves in, all or nothing. The DB session is
stubbed, as in test_mebel.py.
"""
import uuid
from datetime import datetime, timezone

import pytest

from app.models.furniture_project import FurnitureProject
from app.models.mebel_offcut import MebelOffcut
from tests.test_mebel import _Result, _as, _data, _db, _project, _user, client  # noqa: F401


def _offcut(user_id, **kw):
    values = dict(id=uuid.uuid4(), user_id=user_id, material="board", material_id=None, thickness=18, length=800, width=600,
                  source_project_id=None, created_at=datetime.now(timezone.utc))
    values.update(kw)
    return MebelOffcut(**values)


def _body(**kw):
    body = {"material": "board", "materialId": None, "thickness": 18, "length": 800, "width": 600}
    body.update(kw)
    return body


def test_list_and_add_offcuts_are_the_callers(client):
    user = _user()
    mine = _offcut(user.id)
    _as(user, _db(_Result(many=[mine])))
    r = client.get("/api/v1/mebel/offcuts")
    assert r.status_code == 200
    assert r.json()[0]["length"] == 800 and r.json()[0]["materialId"] is None

    db = _db(_Result(one=3))
    _as(user, db)
    r = client.post("/api/v1/mebel/offcuts", json=_body(materialId="m1"))
    assert r.status_code == 201, r.text
    added = db.add.call_args.args[0]
    assert added.user_id == user.id and added.material_id == "m1" and added.source_project_id is None


def test_offcut_limits(client):
    user = _user()
    for bad in [_body(length=199), _body(width=10001), _body(thickness=0), _body(material="glass")]:
        _as(user, _db(_Result(one=0)))
        assert client.post("/api/v1/mebel/offcuts", json=bad).status_code == 422
    # as long as a sheet can be (LDSP is sold 5.6 m long too)
    _as(user, _db(_Result(one=0)))
    assert client.post("/api/v1/mebel/offcuts", json=_body(length=10000)).status_code == 201
    _as(user, _db(_Result(one=500)))
    assert client.post("/api/v1/mebel/offcuts", json=_body()).status_code == 422


def test_a_2_5_mm_hdf_offcut_is_kept_as_it_is(client):
    user = _user()
    _as(user, _db(_Result(many=[_offcut(user.id, material="back", thickness=2.5)])))
    assert client.get("/api/v1/mebel/offcuts").json()[0]["thickness"] == 2.5

    db = _db(_Result(one=0))
    _as(user, db)
    r = client.post("/api/v1/mebel/offcuts", json=_body(material="back", thickness=2.5))
    assert r.status_code == 201, r.text
    assert r.json()["thickness"] == 2.5 and float(db.add.call_args.args[0].thickness) == 2.5

    # "Kesildi" on a job with 2.5 mm HDF
    project = _project(user.id)
    db = _db(_Result(one=project), _Result(one=0))
    _as(user, db)
    r = client.post(f"/api/v1/mebel/projects/{project.id}/cut", json={"used": [], "produced": [_body(material="back", thickness=2.5)]})
    assert r.status_code == 200, r.text
    assert [float(c.args[0].thickness) for c in db.add.call_args_list] == [2.5]

    _as(user, _db(_Result(one=0)))
    assert client.post("/api/v1/mebel/offcuts", json=_body(thickness=2.55)).status_code == 422


def test_the_thickness_column_holds_a_tenth_of_a_millimetre():
    column = MebelOffcut.__table__.c.thickness.type
    assert (column.precision, column.scale, column.asdecimal) == (4, 1, False)


def test_delete_foreign_offcut_is_404(client):
    _as(_user(), _db(_Result(one=None)))
    assert client.delete(f"/api/v1/mebel/offcuts/{uuid.uuid4()}").status_code == 404


def test_cut_moves_used_out_and_produced_in(client):
    user = _user()
    project = _project(user.id)
    used = _offcut(user.id)
    db = _db(_Result(one=project), _Result(many=[used]), _Result(one=1))
    _as(user, db)
    r = client.post(f"/api/v1/mebel/projects/{project.id}/cut",
                    json={"used": [str(used.id)], "produced": [_body(length=1200, width=400), _body(material="back", thickness=4)]})
    assert r.status_code == 200, r.text
    db.delete.assert_awaited_once_with(used)
    made = [c.args[0] for c in db.add.call_args_list]
    assert [(m.material, m.length) for m in made] == [("board", 1200), ("back", 800)]
    assert all(m.source_project_id == project.id and m.user_id == user.id for m in made)
    db.refresh.assert_awaited_once_with(project, attribute_names=["updated_at"])
    assert project.cut_at is not None and r.json()["cut_at"]


def test_cut_takes_what_a_long_sheet_leaves(client):
    """An offcut over 5 m refused the whole "Kesildi" (audit 2026-12-31, server-8)."""
    user = _user()
    project = _project(user.id)
    db = _db(_Result(one=project), _Result(one=0))
    _as(user, db)
    r = client.post(f"/api/v1/mebel/projects/{project.id}/cut", json={"used": [], "produced": [_body(length=5580, width=900)]})
    assert r.status_code == 200, r.text
    assert [c.args[0].length for c in db.add.call_args_list] == [5580] and project.cut_at is not None


def test_cut_with_a_missing_offcut_is_409_and_changes_nothing(client):
    user = _user()
    project = _project(user.id)
    db = _db(_Result(one=project), _Result(many=[]))
    _as(user, db)
    r = client.post(f"/api/v1/mebel/projects/{project.id}/cut", json={"used": [str(uuid.uuid4())], "produced": [_body()]})
    assert r.status_code == 409
    db.delete.assert_not_awaited()
    db.add.assert_not_called()
    assert project.cut_at is None


def test_cut_twice_is_409(client):
    user = _user()
    project = _project(user.id, cut_at=datetime.now(timezone.utc))
    _as(user, _db(_Result(one=project)))
    assert client.post(f"/api/v1/mebel/projects/{project.id}/cut", json={"used": [], "produced": []}).status_code == 409


STORED = datetime(2026, 12, 29, 9, 30, 15, 123456, tzinfo=timezone.utc)


@pytest.mark.parametrize("stamp,answer", [
    ("2026-12-29T09:30:15.123455Z", 409),   # changed on another device since the page read it
    ("2026-12-29T14:30:15.123456+05:00", 200),
    (None, 200),                            # a page opened before this sends no stamp
])
def test_cut_is_of_the_version_on_the_page(client, stamp, answer):
    """An older page marked the other device's version as cut (review 2026-12-31, saver-3)."""
    user = _user()
    project = _project(user.id, updated_at=STORED)
    used = _offcut(user.id)
    db = _db(_Result(one=project), _Result(many=[used]), _Result(one=1))
    _as(user, db)
    body = {"used": [str(used.id)], "produced": [_body()], **({"expected_updated_at": stamp} if stamp else {})}
    r = client.post(f"/api/v1/mebel/projects/{project.id}/cut", json=body)
    assert r.status_code == answer, r.text
    if answer == 409:
        assert project.cut_at is None
        db.delete.assert_not_awaited()
        db.add.assert_not_called()


def test_offcuts_survive_their_project():
    fk = next(iter(MebelOffcut.__table__.c.source_project_id.foreign_keys))
    assert fk.ondelete == "SET NULL"
    assert "cut_at" in FurnitureProject.__table__.c


def test_cut_keeps_the_store_within_500(client):
    user = _user()
    project = _project(user.id)
    # 498 held: of three produced pieces only the two largest fit
    db = _db(_Result(one=project), _Result(one=498))
    _as(user, db)
    r = client.post(f"/api/v1/mebel/projects/{project.id}/cut",
                    json={"used": [], "produced": [_body(length=300, width=300), _body(length=1200, width=800), _body(length=900, width=600)]})
    assert r.status_code == 200, r.text
    assert sorted(c.args[0].length for c in db.add.call_args_list) == [900, 1200]


def test_offcuts_are_indexed_by_their_source():
    assert any(ix.columns.keys() == ["source_project_id"] for ix in MebelOffcut.__table__.indexes)
