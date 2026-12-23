"""Finished renders are saved: the tasks record a row, the API lists and deletes them."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from app.api.v1.deps import get_current_active_user
from app.database import get_db
from app.main import app


@pytest.fixture(autouse=True)
def _no_push_broker():
    with patch("app.services.push.notify"):
        yield


def _fake_http():
    http = MagicMock()
    http.__aenter__ = AsyncMock(return_value=http)
    http.__aexit__ = AsyncMock(return_value=False)
    fetched = MagicMock(content=b"jpeg")
    fetched.raise_for_status = MagicMock()
    http.get = AsyncMock(return_value=fetched)
    return http


@pytest.mark.asyncio
class TestTasksSaveWhatTheyMake:
    async def test_render_saves_with_room_and_prompt(self):
        from app.tasks import media

        api = MagicMock(render_interior=AsyncMock(return_value="https://cdn/r.jpg"))
        with patch("app.core.storage.download_file", new=AsyncMock(return_value=b"s")), \
             patch("app.core.storage.upload_file", new=AsyncMock(return_value="https://s3/x.jpg")), \
             patch("app.core.storage.delete_file", new=AsyncMock()), \
             patch("app.services.myarchitect.get_myarchitect_client", return_value=api), \
             patch("httpx.AsyncClient", return_value=_fake_http()), \
             patch("app.tasks.media._save_render", new=AsyncMock()) as save:
            out = await media._render_room_image("u1", "k", "image/jpeg", "warm oak", "room-1")
        kw = save.await_args.kwargs
        assert kw["key"] == out["key"] and kw["url"] == "https://s3/x.jpg"
        assert kw["kind"] == "render" and kw["room_id"] == "room-1" and kw["prompt"] == "warm oak"

    async def test_failed_render_saves_nothing(self):
        from app.services.myarchitect import MyArchitectError
        from app.tasks import media

        api = MagicMock(render_interior=AsyncMock(side_effect=MyArchitectError("boom")))
        with patch("app.core.storage.download_file", new=AsyncMock(return_value=b"s")), \
             patch("app.core.storage.delete_file", new=AsyncMock()), \
             patch("app.services.myarchitect.get_myarchitect_client", return_value=api), \
             patch("app.tasks.media._save_render", new=AsyncMock()) as save:
            await media._render_room_image("u1", "k", "image/jpeg", "p", "room-1")
        save.assert_not_awaited()

    async def test_relight_and_upscale_save_with_their_parent(self):
        from app.tasks import media

        api = MagicMock(
            set_atmosphere=AsyncMock(return_value="https://cdn/l.jpg"),
            upscale=AsyncMock(return_value="https://cdn/u.jpg"),
        )
        with patch("app.core.storage.download_file", new=AsyncMock(return_value=b"s")), \
             patch("app.core.storage.upload_file", new=AsyncMock(return_value="https://s3/x.jpg")), \
             patch("app.services.myarchitect.get_myarchitect_client", return_value=api), \
             patch("httpx.AsyncClient", return_value=_fake_http()), \
             patch("app.tasks.media._save_render", new=AsyncMock()) as save:
            await media._relight_render("u1", "renders/u1/a.jpg", "warm_lamps")
            await media._upscale_render("u1", "renders/u1/a.jpg")
        relight, upscale = (c.kwargs for c in save.await_args_list)
        assert relight["kind"] == "relight" and relight["lighting"] == "warm_lamps" and relight["parent_key"] == "renders/u1/a.jpg"
        assert upscale["kind"] == "upscale" and upscale["parent_key"] == "renders/u1/a.jpg"

    async def test_a_failed_save_does_not_fail_the_render(self):
        from app.tasks import media

        with patch("sqlalchemy.ext.asyncio.create_async_engine", side_effect=RuntimeError("db down")):
            await media._save_render("00000000-0000-0000-0000-000000000001", key="k", url="u", kind="render")


def _row(user_id, **over):
    row = MagicMock()
    row.id = uuid.uuid4()
    row.user_id = user_id
    row.key = f"renders/{user_id}/a.jpg"
    row.url = "https://s3/a.jpg"
    row.kind = "render"
    row.lighting = None
    row.prompt = "p"
    row.panorama = True
    row.parent_key = None
    row.source_id = None
    row.has_source = False
    row.room_id = uuid.uuid4()
    row.created_at = datetime.now(timezone.utc)
    for k, v in over.items():
        setattr(row, k, v)
    return row


@pytest.fixture
def client():
    user = MagicMock(id=uuid.uuid4(), is_active=True, is_admin=False)
    db = AsyncMock()
    db.add = MagicMock()
    app.dependency_overrides[get_current_active_user] = lambda: user
    app.dependency_overrides[get_db] = lambda: db
    c = TestClient(app)
    c.user, c.db = user, db
    yield c
    app.dependency_overrides.clear()


class TestRoutes:
    def test_list_returns_rows(self, client):
        row = _row(client.user.id)
        client.db.execute.return_value = MagicMock(scalars=lambda: iter([row]))
        res = client.get("/api/v1/renders", params={"room_id": str(row.room_id)})
        assert res.status_code == 200
        assert res.json()[0]["key"] == row.key and res.json()[0]["kind"] == "render"

    def test_list_query_is_limited_to_the_caller(self, client):
        client.db.execute.return_value = MagicMock(scalars=lambda: iter([]))
        client.get("/api/v1/renders")
        sql = str(client.db.execute.await_args.args[0])
        assert "room_renders.user_id" in sql

    def test_delete_own_render(self, client):
        row = _row(client.user.id)
        client.db.execute.return_value = MagicMock(scalar_one_or_none=lambda: row)
        with patch("app.routers.render.delete_file", new=AsyncMock()) as gone:
            res = client.delete(f"/api/v1/renders/{row.id}")
        assert res.status_code == 204
        client.db.delete.assert_awaited_once_with(row)
        gone.assert_awaited_once_with(row.key)

    def test_cannot_delete_someone_elses(self, client):
        row = _row(uuid.uuid4())
        client.db.execute.return_value = MagicMock(scalar_one_or_none=lambda: row)
        res = client.delete(f"/api/v1/renders/{row.id}")
        assert res.status_code == 404
        client.db.delete.assert_not_awaited()

    def test_render_forwards_the_room_id(self, client, monkeypatch):
        from app.routers import render as r

        monkeypatch.setattr(r.settings, "MYARCHITECT_API_KEY", "k")
        monkeypatch.setattr(r.settings, "RENDER_DAILY_LIMIT", 3)
        room = uuid.uuid4()
        with patch("app.routers.render.check_and_increment_budget_for", new=AsyncMock()), \
             patch("app.routers.render.upload_file", new=AsyncMock(return_value="u")), \
             patch("app.routers.render.render_room_image.delay", return_value=MagicMock(id="j")) as delay:
            res = client.post("/api/v1/render", files={"file": ("s.jpg", b"\xff\xd8x", "image/jpeg")}, data={"room_id": str(room)})
        assert res.status_code == 202
        assert delay.call_args.args[4] == str(room)


class TestAllRenders:
    """GET /renders/all: every room's renders for the "Renderlarim" page, a page at a time, with the room's name."""

    def test_lists_with_room_names_and_says_if_more_follow(self, client):
        rows = [(_row(client.user.id), "Mehmonxona"), (_row(client.user.id), None), (_row(client.user.id), "Oshxona")]
        client.db.execute.return_value = MagicMock(all=lambda: rows)
        res = client.get("/api/v1/renders/all", params={"limit": 2, "offset": 0})
        assert res.status_code == 200
        body = res.json()
        assert [i["room_name"] for i in body["items"]] == ["Mehmonxona", None]
        assert body["has_more"] is True

    def test_the_last_page_has_no_more(self, client):
        client.db.execute.return_value = MagicMock(all=lambda: [(_row(client.user.id), "Zal")])
        body = client.get("/api/v1/renders/all", params={"limit": 2, "offset": 4}).json()
        assert len(body["items"]) == 1 and body["has_more"] is False

    def test_only_the_callers_renders_from_the_offset(self, client):
        client.db.execute.return_value = MagicMock(all=lambda: [])
        client.get("/api/v1/renders/all", params={"limit": 24, "offset": 48})
        stmt = client.db.execute.await_args.args[0]
        sql = str(stmt)
        assert "room_renders.user_id" in sql and "LEFT OUTER JOIN rooms" in sql
        compiled = stmt.compile(compile_kwargs={"literal_binds": True})
        assert "OFFSET 48" in str(compiled) and "LIMIT 25" in str(compiled)


def test_public_render_scope_and_revocation(client):
    row = _row(client.user.id)
    client.db.execute.return_value = MagicMock(scalar_one_or_none=lambda: row)
    result = client.post("/api/v1/render/share", json={"key": row.key})
    assert result.status_code == 200
    token = result.json()["token"]
    assert row.shared_total is None
    assert "user_id" in str(client.db.execute.await_args.args[0])
    result = client.get("/api/v1/public/renders/" + token)
    assert result.json() == {"url": row.url, "panorama": True, "total_uzs": None}
    assert "no-store" in result.headers["cache-control"]
    assert client.post("/api/v1/render/unshare", json={"key": row.key}).status_code == 204
    assert row.share_token is None and row.shared_total is None
    client.db.execute.return_value = MagicMock(scalar_one_or_none=lambda: None)
    assert client.get("/api/v1/public/renders/" + token).status_code == 404
    assert client.post("/api/v1/render/share", json={"key": "another"}).status_code == 404


def test_total_requires_independent_room_ownership(client):
    from fastapi import HTTPException
    row = _row(client.user.id, share_token="old")
    client.db.execute.return_value = MagicMock(scalar_one_or_none=lambda: row)
    body = {"key": row.key, "include_total": True}
    with patch("app.services.room_access.get_owned_room", new=AsyncMock(side_effect=HTTPException(404))):
        assert client.post("/api/v1/render/share", json=body).status_code == 404
    assert row.share_token == "old"
    with patch("app.services.room_access.get_owned_room", new=AsyncMock()) as owned:
        client.db.execute.side_effect = [MagicMock(scalar_one_or_none=lambda: row), MagicMock(scalar_one_or_none=lambda: 500)]
        result = client.post("/api/v1/render/share", json=body)
        owned.assert_awaited_once_with(row.room_id, client.user.id, client.db)
        assert result.json()["total_uzs"] == 500
        assert row.share_token != "old"


@pytest.mark.asyncio
async def test_private_capture_survives_original_until_last_variant_is_deleted(tmp_path, monkeypatch):
    from sqlalchemy import select
    from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

    from app.config import settings
    from app.models.room_render import RenderSource, RoomRender
    from app.routers.render import _owned_source, _preserve_scene, delete_render
    from app.tasks.media import _save_render

    url = f"sqlite+aiosqlite:///{tmp_path / 'history.db'}"
    monkeypatch.setattr(settings, "DATABASE_URL", url)
    engine = create_async_engine(url)
    user = MagicMock(id=uuid.uuid4())
    try:
        async with engine.begin() as connection:
            await connection.run_sync(RenderSource.__table__.create)
            await connection.run_sync(RoomRender.__table__.create)
        await _save_render(str(user.id), key="a", url="url", kind="render", source=b"studio",
                           content_type="image/jpeg", room_snapshot={"preserveScene": True})
        await _save_render(str(user.id), key="b", url="url", kind="relight", parent_key="a")
        await _save_render(str(user.id), key="c", url="url", kind="upscale", parent_key="b")
        async with AsyncSession(engine) as db:
            a, b, c = (await db.scalars(select(RoomRender).order_by(RoomRender.key))).all()
            assert a.source_id == b.source_id == c.source_id and a.has_source
            assert await _preserve_scene(db, user.id, c.key)
            assert await db.scalar(_owned_source(c.id, uuid.uuid4())) is None
            with patch("app.routers.render.delete_file", new=AsyncMock()):
                await delete_render(a.id, user, db)
                await delete_render(b.id, user, db)
                assert (await db.scalar(_owned_source(c.id, user.id))).image == b"studio"
                await delete_render(c.id, user, db)
                assert await db.scalar(select(RenderSource.id)) is None
    finally:
        await engine.dispose()


@pytest.mark.asyncio
async def test_fidelity_transfers_light_after_seam_and_saves_unmodified_source():
    from app.tasks import media

    api = MagicMock(render_interior=AsyncMock(return_value="https://cdn/r.jpg"))
    snapshot = {"preserveScene": True}
    with patch("app.core.storage.download_file", new=AsyncMock(return_value=b"studio")), \
         patch("app.core.storage.upload_file", new=AsyncMock(return_value="url")) as upload, \
         patch("app.core.storage.delete_file", new=AsyncMock()), \
         patch("app.services.myarchitect.get_myarchitect_client", return_value=api), \
         patch("app.services.pano_seam.make_wrap_seamless", return_value=b"fixed"), \
         patch("app.services.render_fidelity.preserve_scene", return_value=b"faithful") as preserve, \
         patch("httpx.AsyncClient", return_value=_fake_http()), \
         patch("app.tasks.media._save_render", new=AsyncMock()) as save:
        await media._render_room_image("u1", "k", "image/jpeg", "oak", room_snapshot=snapshot)
    preserve.assert_called_once_with(b"studio", b"fixed")
    assert upload.await_args.args[0] == b"faithful"
    assert save.await_args.kwargs["source"] == b"studio"
    assert save.await_args.kwargs["room_snapshot"] == snapshot
