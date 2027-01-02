"""
User 3D-model persistence tests.

The rules that matter: only real GLBs get in, everything is scoped to the
current user (list, patch, delete), and re-uploading the same bytes updates
the existing entry instead of duplicating it.

Storage and the DB session are stubbed — these cover the router's contract,
not Postgres.
"""
import io
import uuid
from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from app.api.v1.deps import get_current_active_user
from app.database import get_db
from app.main import app
from app.models.user_model import UserModel


def _user():
    user = MagicMock()
    user.id = uuid.uuid4()
    user.is_active = True
    user.is_admin = False
    return user


class _Result:
    def __init__(self, one=None, many=()):
        self._one = one
        self._many = list(many)

    def scalar_one_or_none(self):
        return self._one

    def scalars(self):
        return self

    def all(self):
        return self._many


def _db(execute_result=None):
    db = AsyncMock()
    db.execute = AsyncMock(return_value=execute_result or _Result())
    db.flush = AsyncMock()
    db.delete = AsyncMock()
    db.add = MagicMock()
    db.info = {}  # after-commit hooks (the compress request) are queued here

    async def _refresh(obj, attribute_names=None):
        if obj.id is None:
            obj.id = uuid.uuid4()
        if obj.created_at is None:
            obj.created_at = datetime.now(timezone.utc)

    db.refresh = AsyncMock(side_effect=_refresh)
    return db


@pytest.fixture
def client():
    yield TestClient(app)
    app.dependency_overrides.clear()


def _as(user, db):
    app.dependency_overrides[get_current_active_user] = lambda: user
    app.dependency_overrides[get_db] = lambda: db


GLB = b"glTF" + b"\x02\x00\x00\x00" + b"0" * 64


MADE_FIELDS = ("mebel_project_id", "mebel_part", "version", "is_empty", "price_incomplete", "has_base")


def _model(user_id=None, **kw):
    defaults = dict(
        id=uuid.uuid4(),
        user_id=user_id or uuid.uuid4(),
        name="divan.glb",
        category="divan",
        placement="pol",
        price_uzs=1_500_000,
        scale=0.01,
        size_w_m=1.8,
        size_d_m=0.9,
        size_h_m=0.8,
        has_textures=True,
        storage_key="models/u/a.glb",
        thumb_key=None,
        content_type="model/gltf-binary",
        size_bytes=len(GLB),
        sha256="hash",
        created_at=datetime.now(timezone.utc),
    )
    defaults.update(kw)
    return UserModel(**defaults)


class TestUpload:
    @patch("app.routers.user_models.upload_file", new_callable=AsyncMock, return_value="models/u/a.glb")
    def test_upload_persists_and_echoes_metadata(self, upload_mock, client):
        user = _user()
        _as(user, _db())
        response = client.post(
            "/api/v1/user-models",
            files={"file": ("divan.glb", io.BytesIO(GLB), "model/gltf-binary")},
            data={
                "name": "divan",
                "scale": "0.01",
                "size_w_m": "1.8",
                "size_d_m": "0.9",
                "size_h_m": "0.8",
                "has_textures": "true",
                "category": "divan",
                "price_uzs": "1500000",
            },
        )
        assert response.status_code == 201
        body = response.json()
        assert body["name"] == "divan"
        assert body["category"] == "divan"
        assert body["size_w_m"] == 1.8
        assert body["has_textures"] is True
        assert upload_mock.await_count == 1

    def test_rejects_non_glb_bytes(self, client):
        _as(_user(), _db())
        response = client.post(
            "/api/v1/user-models",
            files={"file": ("fake.glb", io.BytesIO(b"not a model"), "model/gltf-binary")},
            data={"name": "x"},
        )
        assert response.status_code == 415

    def test_rejects_wrong_content_type(self, client):
        _as(_user(), _db())
        response = client.post(
            "/api/v1/user-models",
            files={"file": ("a.png", io.BytesIO(GLB), "image/png")},
            data={"name": "x"},
        )
        assert response.status_code == 415

    @patch("app.routers.user_models.upload_file", new_callable=AsyncMock)
    def test_same_bytes_update_existing_entry(self, upload_mock, client):
        user = _user()
        existing = _model(user_id=user.id, name="old")
        _as(user, _db(_Result(one=existing)))
        response = client.post(
            "/api/v1/user-models",
            files={"file": ("new-name.glb", io.BytesIO(GLB), "model/gltf-binary")},
            data={"name": "new name", "category": "stol"},
        )
        assert response.status_code == 201
        assert response.json()["name"] == "new name"
        assert existing.category == "stol"
        upload_mock.assert_not_awaited()  # no second copy of the bytes

    @patch("app.routers.user_models.upload_file", new_callable=AsyncMock, return_value="models/u/a.glb")
    def test_the_bytes_of_a_made_piece_do_not_count_as_the_same_file(self, upload_mock, client):
        """Two furniture projects with the same cabinet, or a plain upload of one, must not fight over a row."""
        db = _db()
        _as(_user(), db)
        response = client.post(
            "/api/v1/user-models",
            files={"file": ("a.glb", io.BytesIO(GLB), "model/gltf-binary")}, data={"name": "x"},
        )
        assert response.status_code == 201
        assert "user_models.mebel_part IS NULL" in str(db.execute.await_args.args[0])


class TestList:
    def test_lists_own_models(self, client):
        user = _user()
        rows = [_model(user_id=user.id), _model(user_id=user.id)]
        _as(user, _db(_Result(many=rows)))
        response = client.get("/api/v1/user-models")
        assert response.status_code == 200
        assert len(response.json()) == 2
        assert response.json()[0]["url"].endswith("/media/models/u/a.glb")

    def test_an_ordinary_model_is_linked_to_no_furniture_project(self, client):
        user = _user()
        _as(user, _db(_Result(many=[_model(user_id=user.id)])))
        [body] = client.get("/api/v1/user-models").json()
        assert {k: body[k] for k in MADE_FIELDS} == {
            "mebel_project_id": None, "mebel_part": None, "version": 1,
            "is_empty": False, "price_incomplete": False, "has_base": False,
        }

    def test_an_empty_made_piece_has_no_file_to_fetch(self, client):
        user, project = _user(), uuid.uuid4()
        row = _model(user_id=user.id, mebel_project_id=project, mebel_part="wall", version=3, is_empty=True,
                     price_incomplete=True, has_base=True, storage_key="", thumb_key=None)
        _as(user, _db(_Result(many=[row])))
        [body] = client.get("/api/v1/user-models").json()
        assert (body["url"], body["thumbnail_url"]) == ("", None)
        assert {k: body[k] for k in MADE_FIELDS} == {
            "mebel_project_id": str(project), "mebel_part": "wall", "version": 3,
            "is_empty": True, "price_incomplete": True, "has_base": True,
        }
        assert "mebel_state_key" not in body  # the furniture page's own mark; its own route answers it


class TestUpdate:
    def test_patch_touches_only_given_fields(self, client):
        user = _user()
        model = _model(user_id=user.id)
        _as(user, _db(_Result(one=model)))
        response = client.patch(
            f"/api/v1/user-models/{model.id}",
            json={"price_uzs": 900000},
        )
        assert response.status_code == 200
        body = response.json()
        assert body["price_uzs"] == 900000
        assert body["name"] == "divan.glb"  # untouched

    @patch("app.routers.admin_catalog.delete_file", new_callable=AsyncMock)
    def test_the_compressed_copy_goes_with_the_model(self, delete_mock, client):
        user = _user()
        model = _model(user_id=user.id, opt_key="models/u/a.opt.glb")
        import asyncio
        from app.database import _run_after_commit_hooks
        db = _db(_Result(one=model))
        db.info = {}
        _as(user, db)
        assert client.delete(f"/api/v1/user-models/{model.id}").status_code == 204
        delete_mock.assert_not_awaited()
        asyncio.run(_run_after_commit_hooks(db))
        assert "models/u/a.opt.glb" in {c.args[0] for c in delete_mock.await_args_list}

    def test_missing_model_is_404(self, client):
        _as(_user(), _db(_Result(one=None)))
        response = client.patch(f"/api/v1/user-models/{uuid.uuid4()}", json={"name": "X"})
        assert response.status_code == 404


class TestDelete:
    @patch("app.routers.admin_catalog.delete_file", new_callable=AsyncMock)
    def test_delete_removes_row_and_files(self, delete_mock, client, monkeypatch):
        user = _user()
        import asyncio
        from app.database import _run_after_commit_hooks
        from app.config import settings
        model = _model(user_id=user.id, thumb_key="https://store.test/test-bucket/models/u/a.jpg")
        db = _db(_Result(one=model))
        db.info = {}
        monkeypatch.setattr(settings, "S3_ENDPOINT_URL", "https://store.test")
        monkeypatch.setattr(settings, "S3_BUCKET", "test-bucket")
        _as(user, db)
        response = client.delete(f"/api/v1/user-models/{model.id}")
        assert response.status_code == 204
        db.delete.assert_awaited_once_with(model)
        delete_mock.assert_not_awaited()
        asyncio.run(_run_after_commit_hooks(db))
        assert "models/u/a.jpg" in {c.args[0] for c in delete_mock.await_args_list}
        assert delete_mock.await_count == 2  # GLB + thumbnail

    def test_missing_model_is_404(self, client):
        _as(_user(), _db(_Result(one=None)))
        response = client.delete(f"/api/v1/user-models/{uuid.uuid4()}")
        assert response.status_code == 404


class TestMadePiece:
    """A row sent from a furniture project: it is changed only there, and never deleted."""

    def _made(self, user, **kw):
        return _model(user_id=user.id, mebel_project_id=uuid.uuid4(), mebel_part="floor", mebel_state_key="s1",
                      version=4, is_empty=False, thumb_key="models/u/a.jpg", opt_key="models/u/a.opt.glb", **kw)

    @pytest.mark.parametrize("change", [
        {"name": "X"}, {"price_uzs": 1}, {"category": "stol"}, {"placement": "ship"}, {},
    ])
    def test_it_cannot_be_edited_in_the_studio(self, client, change):
        user = _user()
        row = self._made(user)
        before = (row.name, row.price_uzs, row.category, row.placement, row.version)
        db = _db(_Result(one=row))
        _as(user, db)
        response = client.patch(f"/api/v1/user-models/{row.id}", json=change)
        assert response.status_code == 409
        assert response.json()["detail"] == "Yasalgan mebel faqat mebel sahifasida o'zgaradi"
        assert (row.name, row.price_uzs, row.category, row.placement, row.version) == before
        db.flush.assert_not_awaited()

    def test_deleting_it_empties_the_row_and_keeps_its_id(self, client):
        user = _user()
        row = self._made(user)
        row_id, project_id = row.id, row.mebel_project_id
        db = _db(_Result(one=row))
        _as(user, db)
        with patch("app.routers.admin_catalog.delete_file", new_callable=AsyncMock) as at_once, \
                patch("app.routers.admin_catalog._delete_files_after_commit") as queued:
            assert client.delete(f"/api/v1/user-models/{row.id}").status_code == 204
        db.delete.assert_not_awaited()
        db.flush.assert_awaited()
        assert (row.id, row.mebel_project_id, row.mebel_part) == (row_id, project_id, "floor")
        assert (row.is_empty, row.mebel_state_key, row.version) == (True, None, 5)
        assert (row.storage_key, row.opt_key, row.thumb_key) == ("", None, None)
        at_once.assert_not_awaited()  # the commit may yet fail
        assert set(queued.call_args.args[1]) == {"models/u/a.glb", "models/u/a.opt.glb", "models/u/a.jpg"}

    def test_deleting_it_twice_changes_nothing_the_second_time(self, client):
        user = _user()
        row = _model(user_id=user.id, mebel_part="wall", version=5, is_empty=True, storage_key="")
        db = _db(_Result(one=row))
        _as(user, db)
        with patch("app.routers.admin_catalog._delete_files_after_commit") as queued:
            assert client.delete(f"/api/v1/user-models/{row.id}").status_code == 204
        db.delete.assert_not_awaited()
        queued.assert_not_called()
        assert (row.version, row.is_empty) == (5, True)

    def test_files_kept_in_object_storage_are_deleted_by_their_key(self, client, monkeypatch):
        """With S3 the row holds the file's public address; the storage knows it by its key."""
        from app.config import settings

        monkeypatch.setattr(settings, "S3_BUCKET", "andoza")
        monkeypatch.setattr(settings, "S3_ENDPOINT_URL", "https://s3.example.com")
        user = _user()
        row = _model(user_id=user.id, mebel_part="floor", version=1, is_empty=False,
                     storage_key="https://s3.example.com/andoza/models/u/a.glb")
        _as(user, _db(_Result(one=row)))
        with patch("app.routers.admin_catalog._delete_files_after_commit") as queued:
            assert client.delete(f"/api/v1/user-models/{row.id}").status_code == 204
        assert queued.call_args.args[1] == ["models/u/a.glb"]
