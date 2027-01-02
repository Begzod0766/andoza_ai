"""PUT/GET /mebel/projects/{id}/studio-model: a furniture project's model in the 3D Studio.

What is refused, and that a refused request leaves nothing behind: no file, no row. The session
and the storage are stubbed; tests/test_mebel_studio_pg.py runs the real SQL and real files.
"""
import io
import json
import uuid
from datetime import timedelta
from unittest.mock import AsyncMock, patch

import pytest

from app.models.user_model import UserModel
from tests.test_mebel import _as, _db, _project, _Result, _user, client  # noqa: F401  (fixture)
from tests.test_user_model_scale import _box

CABINET = _box([-0.3, 0, -0.28], [0.3, 0.72, 0.28])
JPEG = b"\xff\xd8\xff" + b"0" * 64


def _piece(part="floor", **kw):
    return {"part": part, "name": "Oshxona", "price_uzs": 5_100_001, "price_incomplete": False,
            "size_w_m": 0.6, "size_d_m": 0.56, "size_h_m": 0.72, "has_base": part == "floor", **kw}


def _files(*parts, glb=CABINET, thumb=JPEG, thumb_type="image/jpeg"):
    out = {}
    for part in parts:
        out[f"{part}_glb"] = (f"{part}.glb", io.BytesIO(glb), "model/gltf-binary")
        if thumb is not None:
            out[f"{part}_thumb"] = (f"{part}.jpg", io.BytesIO(thumb), thumb_type)
    return out


def _put(client, project, pieces, files=None, **form):
    data = {"expected_updated_at": project.updated_at.isoformat(), "state_key": "s1",
            "pieces": json.dumps(pieces) if isinstance(pieces, list) else pieces, **form}
    return client.put(f"/api/v1/mebel/projects/{project.id}/studio-model",
                      data={k: v for k, v in data.items() if v is not None},
                      files=_files("floor", "wall") if files is None else files)


@pytest.fixture
def storage():
    """upload_file (answers as the local disk does) and delete_file, watched."""
    with patch("app.routers.mebel_studio.upload_file", new_callable=AsyncMock,
               side_effect=lambda data, key, **kw: f"/media/{key}") as up, \
            patch("app.routers.admin_catalog.delete_file", new_callable=AsyncMock) as gone:
        up.deleted = gone
        yield up


def _signed_in(*results):
    """A user, their project, and a session that answers with the project and then *results*."""
    user = _user()
    project = _project(user.id)
    db = _db(_Result(one=project), *(results or [_Result(many=[])]))
    db.info = {}
    _as(user, db)
    return user, project, db


def _nothing_written(storage, db):
    storage.assert_not_awaited()
    db.add.assert_not_called()
    db.flush.assert_not_awaited()


def test_send_after_account_merge_stops_before_locking_the_old_project(client, storage):
    _, project, db = _signed_in()
    db.scalar.return_value = None
    assert _put(client, project, [_piece("floor")]).status_code == 404
    db.execute.assert_not_awaited()
    _nothing_written(storage, db)


def test_both_halves_are_stored_and_answered_floor_first(client, storage):
    user, project, db = _signed_in()
    r = _put(client, project, [_piece("wall", name="Oshxona · tepa qator"), _piece("floor")])
    assert r.status_code == 200, r.text
    floor, wall = r.json()["pieces"]
    assert (floor["part"], wall["part"]) == ("floor", "wall")
    for answered in (floor, wall):
        assert {k: answered[k] for k in ("state_key", "version", "is_empty")} == {
            "state_key": "s1", "version": 1, "is_empty": False}
    rows = {c.args[0].mebel_part: c.args[0] for c in db.add.call_args_list}
    assert {str(rows["floor"].id), str(rows["wall"].id)} == {floor["model_id"], wall["model_id"]}
    assert rows["wall"].name == "Oshxona · tepa qator"
    assert (rows["floor"].placement, rows["wall"].placement) == ("pol", "devor")
    for row in rows.values():
        assert (row.user_id, row.mebel_project_id) == (user.id, project.id)
        assert (row.category, row.scale, row.has_textures) == ("shkaf", 1.0, False)
        assert row.storage_key.startswith(f"models/{user.id}/") and row.storage_key.endswith(".glb")
    assert storage.await_count == 4  # two models, two pictures
    storage.deleted.assert_not_awaited()


def test_what_the_page_sends_of_the_servers_own_fields_is_ignored(client, storage):
    _, project, db = _signed_in()
    r = _put(client, project, [_piece(category="divan", placement="ship", scale=3, has_textures=True)], _files("floor"))
    assert r.status_code == 200, r.text
    row = db.add.call_args.args[0]
    assert (row.category, row.placement, row.scale, row.has_textures) == ("shkaf", "pol", 1.0, False)


def test_made_pieces_are_never_queued_for_compression(client, storage):
    _, project, db = _signed_in()
    with patch("app.services.model_optimize_queue.enqueue_optimize_after_commit") as queued:
        assert _put(client, project, [_piece()], _files("floor")).status_code == 200
    queued.assert_not_called()
    assert db.info == {}  # nothing waits for the commit: there is no old file either


# --- refusals ------------------------------------------------------------------------------------

def test_someone_elses_project_is_not_found(client, storage):
    user, project, db = _signed_in()
    project.user_id = uuid.uuid4()
    assert _put(client, project, [_piece()]).status_code == 404
    _nothing_written(storage, db)
    db.execute = AsyncMock(side_effect=[_Result(one=project)])
    assert client.get(f"/api/v1/mebel/projects/{project.id}/studio-model").status_code == 404


def test_a_model_of_an_older_copy_is_refused(client, storage):
    """Review focus 2: the project was saved elsewhere between the export and the upload."""
    _, project, db = _signed_in()
    stale = (project.updated_at - timedelta(seconds=1)).isoformat()
    r = _put(client, project, [_piece()], expected_updated_at=stale)
    assert r.status_code == 409
    assert r.json()["detail"] == "Loyiha boshqa joyda o'zgartirilgan. Saqlashdan oldin qayta yuklang."
    _nothing_written(storage, db)
    storage.deleted.assert_not_awaited()


def test_a_model_over_5_mb_is_refused(client, storage):
    _, project, db = _signed_in()
    r = _put(client, project, [_piece()], _files("floor", glb=CABINET + b"0" * (5 * 1024 * 1024)))
    assert r.status_code == 413
    assert r.json()["detail"] == "Model hajmi 5 MB dan oshmasligi kerak"
    _nothing_written(storage, db)


@pytest.mark.parametrize("glb", [b"", b"not a model", b"glTF" + b"\x02\x00\x00\x00" + b"0" * 64])
def test_a_file_that_is_no_model_is_refused(client, storage, glb):
    _, project, db = _signed_in()
    assert _put(client, project, [_piece()], _files("floor", glb=glb)).status_code == 415
    _nothing_written(storage, db)


@pytest.mark.parametrize("pieces", [
    "not json", "null", "{}", "[1]", json.dumps(_piece()),
    [_piece(part="ceiling")], [_piece(name="")], [_piece(name="x" * 121)], [_piece(price_uzs=-1)],
    [_piece(price_uzs=10 ** 19)],  # past what the column holds
    [_piece(size_w_m=0)], [_piece(size_d_m=-1)], [_piece(size_h_m=10.01)],
    json.dumps([_piece(size_w_m=float("nan"))]), json.dumps([_piece(size_w_m=float("inf"))]),
    [{k: v for k, v in _piece().items() if k != "name"}],
    [_piece(), _piece()],  # one half named twice
])
def test_pieces_that_cannot_be_read_are_refused(client, storage, pieces):
    _, project, db = _signed_in()
    r = _put(client, project, pieces)
    assert r.status_code == 422, r.text
    assert r.json()["detail"] == "pieces noto'g'ri"
    _nothing_written(storage, db)


def test_no_pieces_means_there_is_no_cabinet_to_place(client, storage):
    _, project, db = _signed_in()
    r = _put(client, project, [])
    assert (r.status_code, r.json()["detail"]) == (422, "Studioga qo'yadigan shkaf yo'q")
    _nothing_written(storage, db)


def test_a_piece_without_its_file_is_refused(client, storage):
    _, project, db = _signed_in()
    r = _put(client, project, [_piece("floor"), _piece("wall")], _files("floor"))
    assert (r.status_code, r.json()["detail"]) == (422, "wall_glb fayli yuborilmadi")
    _nothing_written(storage, db)


@pytest.mark.parametrize("side", [0.005, 10.5, 600])  # 600: authored in millimetres
def test_a_model_of_an_impossible_size_is_refused(client, storage, side):
    _, project, db = _signed_in()
    r = _put(client, project, [_piece()], _files("floor", glb=_box([0, 0, 0], [side, side / 2, side / 2])))
    assert r.status_code == 422
    assert "m oralig'ida bo'lishi kerak" in r.json()["detail"]
    _nothing_written(storage, db)


@pytest.mark.parametrize("pieces, form", [
    ([_piece()], {"expected_updated_at": None}), ([_piece()], {"expected_updated_at": "kecha"}),
    ([_piece()], {"state_key": None}), ([_piece()], {"state_key": "x" * 65}), (None, {}),
])
def test_the_form_fields_are_required(client, storage, pieces, form):
    _, project, db = _signed_in()
    assert _put(client, project, pieces, **form).status_code == 422
    _nothing_written(storage, db)


def test_a_storage_failure_keeps_nothing_of_the_request(client, storage):
    user, project, db = _signed_in()
    stored = []

    async def upload(data, key, **kw):
        if len(stored) == 2:
            raise OSError("disk full")
        stored.append(key)
        return f"/media/{key}"

    storage.side_effect = upload
    r = _put(client, project, [_piece("floor"), _piece("wall")])
    assert (r.status_code, r.json()["detail"]) == (502, "Modelni saqlab bo'lmadi")
    assert set(stored) <= {c.args[0] for c in storage.deleted.await_args_list}
    db.add.assert_not_called()


def test_a_row_the_database_refuses_leaves_no_file(client, storage):
    _, project, db = _signed_in()
    db.flush = AsyncMock(side_effect=RuntimeError("the database went away"))
    with pytest.raises(RuntimeError):
        _put(client, project, [_piece()], _files("floor"))
    assert storage.await_count == 2
    assert {c.args[0] for c in storage.deleted.await_args_list} == {c.args[1] for c in storage.await_args_list}


@pytest.mark.parametrize("thumb, kind", [(b"0" * (2 * 1024 * 1024 + 1), "image/jpeg"), (b"<html>", "text/html"),
                                         (b"", "image/jpeg")])
def test_a_bad_picture_is_dropped_and_the_model_saved(client, storage, thumb, kind):
    _, project, db = _signed_in()
    r = _put(client, project, [_piece()], _files("floor", thumb=thumb, thumb_type=kind))
    assert r.status_code == 200, r.text
    assert storage.await_count == 1
    assert db.add.call_args.args[0].thumb_key is None


def test_more_than_30_a_minute_is_refused(client, storage):
    user, project, db = _signed_in()
    db.execute = AsyncMock(side_effect=lambda *a, **kw: _Result(one=project))
    for _ in range(30):
        assert _put(client, project, []).status_code == 422
    r = _put(client, project, [_piece()])
    assert r.status_code == 429
    _nothing_written(storage, db)


def test_a_project_never_sent_has_no_pieces(client):
    _, project, _ = _signed_in()
    r = client.get(f"/api/v1/mebel/projects/{project.id}/studio-model")
    assert (r.status_code, r.json()) == (200, {"pieces": []})


def test_an_empty_half_answers_no_state_key(client):
    row = UserModel(id=uuid.uuid4(), mebel_part="wall", mebel_state_key=None, version=2, is_empty=True)
    _, project, _ = _signed_in(_Result(many=[row]))
    r = client.get(f"/api/v1/mebel/projects/{project.id}/studio-model")
    assert r.json() == {"pieces": [
        {"model_id": str(row.id), "part": "wall", "state_key": None, "version": 2, "is_empty": True}]}
