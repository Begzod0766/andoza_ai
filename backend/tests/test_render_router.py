"""POST /render: validation, the daily allowance, and what gets enqueued.

The allowance uses the in-memory Redis fixture. No external storage, AI
provider, broker or database is contacted.
"""
from __future__ import annotations

import uuid
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from app.api.v1.deps import get_current_active_user
from app.database import get_db
from app.main import app
from app.services.llm import BudgetExceededError


@pytest.fixture(autouse=True)
def _no_push_broker():
    with patch("app.services.push.notify"):
        yield


def _user():
    user = MagicMock()
    user.id = uuid.uuid4()
    user.is_active = True
    user.is_admin = False
    return user


@pytest.fixture(autouse=True)
def _no_db_save():
    """The tasks record a finished picture in the DB; these tests are not about that."""
    with patch("app.tasks.media._save_render", new=AsyncMock()) as save:
        yield save


@pytest.fixture
def client(monkeypatch):
    from app.routers import render as render_router

    monkeypatch.setattr(render_router.settings, "MYARCHITECT_API_KEY", "k")
    monkeypatch.setattr(render_router.settings, "RENDER_DAILY_LIMIT", 3)
    db = AsyncMock()
    db.add = MagicMock()
    user = _user()
    app.dependency_overrides[get_current_active_user] = lambda: user
    app.dependency_overrides[get_db] = lambda: db
    c = TestClient(app)
    c.user, c.db = user, db
    yield c
    app.dependency_overrides.clear()


def _post(client, content=b"\xff\xd8jpeg", ctype="image/jpeg", **data):
    return client.post("/api/v1/render", files={"file": ("shot.jpg", content, ctype)}, data=data)


def test_happy_path_stores_source_enqueues_and_records_the_job(client):
    with patch("app.routers.render.upload_file", new=AsyncMock(return_value="u")) as upload, \
         patch("app.routers.render.render_room_image.apply_async") as publish:
        res = _post(client, prompt="  warm oak  ")

    assert res.status_code == 202
    assert res.json() == {"job_id": publish.call_args.kwargs["task_id"]}
    assert client.db.add.call_args.args[0].id == res.json()["job_id"]
    assert publish.call_args.kwargs["headers"]["render_counter"].startswith(f"ai_budget:{client.user.id}:render:")
    assert upload.await_args.args[1].startswith(f"render-sources/{client.user.id}/")
    args = publish.call_args.kwargs["args"]
    assert args[0] == str(client.user.id) and args[2] == "image/jpeg" and args[3] == "warm oak"
    client.db.add.assert_called_once()


def test_over_the_daily_limit_is_429_and_nothing_is_stored(client):
    with patch("app.routers.render.reserve_render", new=AsyncMock(side_effect=BudgetExceededError())), \
         patch("app.routers.render.upload_file", new=AsyncMock()) as upload, \
         patch("app.routers.render.render_room_image.apply_async") as publish:
        res = _post(client)
    assert res.status_code == 429
    upload.assert_not_awaited()
    publish.assert_not_called()


def test_failed_upload_leaves_the_only_attempt_available(client, monkeypatch):
    from app.routers import render

    monkeypatch.setattr(render.settings, "RENDER_DAILY_LIMIT", 1)
    with patch.object(render, "upload_file", side_effect=[OSError("disk full"), "ok"]) as upload, \
         patch.object(render.render_room_image, "apply_async") as publish:
        assert _post(client).status_code == 502
        publish.assert_not_called()
        assert _post(client).status_code == 202
        busy = _post(client)
        assert busy.status_code == 429
        assert busy.json()["detail"] == "Avvalgi render tugashini kuting."
        assert upload.await_count == 2
        publish.assert_called_once()


def test_redis_outage_does_not_claim_daily_exhaustion(client):
    with patch("app.routers.render.reserve_render", side_effect=ConnectionError("unreachable")), \
         patch("app.routers.render.upload_file") as upload:
        client.headers["Accept-Language"] = "en"
        res = _post(client)
    assert res.status_code == 503
    assert res.json()["detail"] == "The render service is temporarily unavailable"
    upload.assert_not_called()


def test_ownership_insert_failure_cannot_launch_work_or_spend_a_slot(client, monkeypatch):
    from app.routers import render

    monkeypatch.setattr(render.settings, "RENDER_DAILY_LIMIT", 1)
    client.db.flush.side_effect = [RuntimeError("db offline"), None]
    with patch.object(render, "upload_file", new=AsyncMock()) as upload, \
         patch.object(render.render_room_image, "apply_async") as publish:
        with pytest.raises(RuntimeError, match="db offline"):
            _post(client)
        upload.assert_not_awaited()
        publish.assert_not_called()
        assert _post(client).status_code == 202


def _post_operation(client, kind):
    if kind == "render":
        return _post(client)
    return client.post(f"/api/v1/render/{kind}", json={
        "render_key": f"renders/{client.user.id}/a.jpg", "lighting": "warm_lamps",
    })


@pytest.mark.parametrize("kind", ["render", "upscale", "relight"])
def test_failed_publish_releases_slot_and_only_deletes_new_upload(client, monkeypatch, kind):
    from app.routers import render

    monkeypatch.setattr(render.settings, "RENDER_DAILY_LIMIT", 1)
    with patch.object(render, "upload_file", new=AsyncMock()) as upload, \
         patch.object(render, "delete_file", new=AsyncMock(side_effect=OSError("storage unavailable"))) as delete, \
         patch.object(render, "_render_room_geometry", new=AsyncMock(return_value=None)), \
         patch("celery.app.task.Task.apply_async", side_effect=[RuntimeError("broker offline"), None]) as publish:
        assert _post_operation(client, kind).status_code == 503
        if kind == "render":
            delete.assert_awaited_once_with(upload.await_args.args[1])
        else:
            delete.assert_not_awaited()
        assert _post_operation(client, kind).status_code == 202
        assert _post_operation(client, kind).status_code == 429
        assert publish.call_count == 2


@pytest.mark.parametrize("kind,worker", [
    ("render", "render_room_image"), ("relight", "relight_render"), ("upscale", "upscale_render"),
])
def test_worker_failure_then_success_uses_one_shared_attempt(client, monkeypatch, kind, worker):
    from app.routers import render
    from app.tasks import media

    monkeypatch.setattr(render.settings, "RENDER_DAILY_LIMIT", 1)
    task = getattr(media, worker)
    with patch.object(render, "upload_file", new=AsyncMock()), \
         patch.object(render, "_render_room_geometry", new=AsyncMock(return_value=None)), \
         patch.object(media, "_" + worker, side_effect=[{"status": "failed"}, {"status": "ok"}]) as work, \
         patch.object(task, "apply_async") as publish:
        for outcome in ("failed", "ok"):
            response = _post_operation(client, kind)
            assert response.status_code == 202
            message = publish.call_args.kwargs
            assert message["task_id"] == response.json()["job_id"]
            # Rejected requests during an in-flight job must not use any allowance.
            assert _post(client).status_code == 429
            task.push_request(id=message["task_id"], headers=message["headers"])
            try:
                assert task.run(*message["args"], **message["kwargs"])["status"] == outcome
            finally:
                task.pop_request()
        assert work.await_count == 2
        assert _post_operation(client, "upscale").status_code == 429


def test_invalid_uploads_do_not_spend_the_allowance(client):
    with patch("app.routers.render.reserve_render", new=AsyncMock()) as budget:
        assert _post(client, ctype="application/pdf").status_code == 415
        assert _post(client, content=b"").status_code == 400
        assert _post(client, content=b"x" * (7 * 1024 * 1024 + 1)).status_code == 413
    budget.assert_not_awaited()


def test_unconfigured_key_or_zero_limit_turns_the_feature_off(client, monkeypatch):
    from app.routers import render as render_router

    monkeypatch.setattr(render_router.settings, "MYARCHITECT_API_KEY", "")
    assert _post(client).status_code == 503
    monkeypatch.setattr(render_router.settings, "MYARCHITECT_API_KEY", "k")
    monkeypatch.setattr(render_router.settings, "RENDER_DAILY_LIMIT", 0)
    assert _post(client).status_code == 503


class TestRenderTask:
    """The Celery task body: success keeps the render, failure is reported not raised."""

    async def test_success_copies_the_render_into_our_storage_and_cleans_up(self):
        from app.tasks import media

        fake_http = MagicMock()
        fake_http.__aenter__ = AsyncMock(return_value=fake_http)
        fake_http.__aexit__ = AsyncMock(return_value=False)
        fetched = MagicMock(content=b"jpegbytes")
        fetched.raise_for_status = MagicMock()
        fake_http.get = AsyncMock(return_value=fetched)
        client = MagicMock(
            render_interior=AsyncMock(return_value="https://cdn.test/r.jpg"),
            auto_prompt=AsyncMock(return_value="should not be used"),
        )

        with patch("app.core.storage.download_file", new=AsyncMock(return_value=b"src")), \
             patch("app.core.storage.upload_file", new=AsyncMock(return_value="https://s3/x.jpg")) as up, \
             patch("app.core.storage.delete_file", new=AsyncMock()) as delete, \
             patch("app.services.myarchitect.get_myarchitect_client", return_value=client), \
             patch("httpx.AsyncClient", return_value=fake_http):
            out = await media._render_room_image("u1", "render-sources/u1/a.jpg", "image/jpeg", "p")

        assert out["status"] == "ok" and out["url"] == "https://s3/x.jpg" and out["key"].startswith("renders/u1/")
        assert up.await_args.args[0] == b"jpegbytes"
        delete.assert_awaited_once_with("render-sources/u1/a.jpg")

    async def test_provider_failure_is_returned_with_the_request_id(self):
        from app.services.myarchitect import MyArchitectError
        from app.tasks import media

        client = MagicMock(
            render_interior=AsyncMock(side_effect=MyArchitectError("boom", request_id="rq")),
            auto_prompt=AsyncMock(return_value="a room"),
        )
        with patch("app.core.storage.download_file", new=AsyncMock(return_value=b"src")), \
             patch("app.core.storage.delete_file", new=AsyncMock()) as delete, \
             patch("app.services.myarchitect.get_myarchitect_client", return_value=client):
            out = await media._render_room_image("u1", "k", "image/jpeg", None)

        assert out == {"status": "failed", "error": "boom", "request_id": "rq"}
        delete.assert_awaited_once_with("k")


def _http_returning(content=b"jpegbytes"):
    fetched = MagicMock(content=content)
    fetched.raise_for_status = MagicMock()
    http = MagicMock(get=AsyncMock(return_value=fetched))
    http.__aenter__ = AsyncMock(return_value=http)
    http.__aexit__ = AsyncMock(return_value=False)
    return http


class TestAutoPrompt:
    async def _run(self, client, prompt):
        from app.tasks import media

        with patch("app.core.storage.download_file", new=AsyncMock(return_value=b"src")), \
             patch("app.core.storage.upload_file", new=AsyncMock(return_value="https://s3/x.jpg")), \
             patch("app.core.storage.delete_file", new=AsyncMock()), \
             patch("app.services.myarchitect.get_myarchitect_client", return_value=client), \
             patch("httpx.AsyncClient", return_value=_http_returning()):
            return await media._render_room_image("u1", "k", "image/jpeg", prompt)

    async def test_an_empty_prompt_is_filled_by_auto_prompt_and_reported_back(self):
        client = MagicMock(
            auto_prompt=AsyncMock(return_value="oak floor, white walls"),
            render_interior=AsyncMock(return_value="https://cdn.test/r.jpg"),
        )
        out = await self._run(client, None)
        assert client.render_interior.await_args.kwargs["prompt"] == "oak floor, white walls"
        assert out["status"] == "ok" and out["prompt"] == "oak floor, white walls"

    async def test_the_users_own_prompt_is_kept_and_costs_no_extra_call(self):
        client = MagicMock(auto_prompt=AsyncMock(), render_interior=AsyncMock(return_value="https://cdn.test/r.jpg"))
        out = await self._run(client, "warm light")
        client.auto_prompt.assert_not_awaited()
        assert client.render_interior.await_args.kwargs["prompt"] == "warm light"
        assert out["prompt"] == "warm light"

    async def test_a_failed_description_does_not_cost_the_user_the_render(self):
        from app.services.myarchitect import MyArchitectError

        client = MagicMock(
            auto_prompt=AsyncMock(side_effect=MyArchitectError("down")),
            render_interior=AsyncMock(return_value="https://cdn.test/r.jpg"),
        )
        out = await self._run(client, None)
        assert out["status"] == "ok" and out["prompt"] is None
        assert client.render_interior.await_args.kwargs["prompt"] is None


class TestRelightTask:
    async def test_relights_the_stored_render_and_keeps_the_result(self):
        from app.tasks import media

        client = MagicMock(set_atmosphere=AsyncMock(return_value="https://cdn.test/lit.jpg"))
        with patch("app.core.storage.download_file", new=AsyncMock(return_value=b"orig")) as dl, \
             patch("app.core.storage.upload_file", new=AsyncMock(return_value="https://s3/lit.jpg")) as up, \
             patch("app.services.myarchitect.get_myarchitect_client", return_value=client), \
             patch("httpx.AsyncClient", return_value=_http_returning(b"litbytes")):
            out = await media._relight_render("u1", "renders/u1/a.jpg", "warm_lamps")

        dl.assert_awaited_once_with("renders/u1/a.jpg")
        assert client.set_atmosphere.await_args.args[1] == "warm_lamps"
        assert out["status"] == "ok" and out["lighting"] == "warm_lamps" and out["key"].startswith("renders/u1/")
        assert up.await_args.args[0] == b"litbytes"

    async def test_a_provider_failure_is_reported(self):
        from app.services.myarchitect import MyArchitectError
        from app.tasks import media

        client = MagicMock(set_atmosphere=AsyncMock(side_effect=MyArchitectError("nope", request_id=7)))
        with patch("app.core.storage.download_file", new=AsyncMock(return_value=b"orig")), \
             patch("app.services.myarchitect.get_myarchitect_client", return_value=client):
            out = await media._relight_render("u1", "renders/u1/a.jpg", "warm_lamps")
        assert out == {"status": "failed", "error": "nope", "request_id": 7}


class TestRelightRoute:
    def _key(self, client):
        return f"renders/{client.user.id}/abc.jpg"

    def test_happy_path_enqueues_and_spends_one_allowance(self, client):
        with patch("app.routers.render.relight_render.apply_async") as publish:
            res = client.post("/api/v1/render/relight", json={"render_key": self._key(client), "lighting": "golden_light"})
        assert res.status_code == 202 and res.json() == {"job_id": publish.call_args.kwargs["task_id"]}
        assert client.db.add.call_args.args[0].id == res.json()["job_id"]
        assert publish.call_args.kwargs["args"] == (str(client.user.id), self._key(client), "golden_light")
        client.db.add.assert_called_once()

    def test_unknown_lighting_is_422(self, client):
        res = client.post("/api/v1/render/relight", json={"render_key": self._key(client), "lighting": "disco"})
        assert res.status_code == 422

    @pytest.mark.parametrize("key", [
        "renders/someone-else/abc.jpg",
        "render-sources/x/abc.jpg",
        "thumbnails/x.jpg",
    ])
    def test_only_the_callers_own_renders_can_be_relit(self, client, key):
        with patch("app.routers.render.relight_render.apply_async") as publish:
            res = client.post("/api/v1/render/relight", json={"render_key": key, "lighting": "warm_lamps"})
        assert res.status_code == 404
        publish.assert_not_called()

    def test_path_traversal_is_refused(self, client):
        key = f"renders/{client.user.id}/../../secrets.jpg"
        res = client.post("/api/v1/render/relight", json={"render_key": key, "lighting": "warm_lamps"})
        assert res.status_code == 404

    def test_over_the_limit_is_429(self, client):
        with patch("app.routers.render.reserve_render", new=AsyncMock(side_effect=BudgetExceededError())), \
             patch("app.routers.render.relight_render.apply_async") as publish:
            res = client.post("/api/v1/render/relight", json={"render_key": self._key(client), "lighting": "warm_lamps"})
        assert res.status_code == 429
        publish.assert_not_called()


class TestUpscaleTask:
    async def test_upscales_to_4k_jpg_and_keeps_the_result(self):
        from app.tasks import media

        client = MagicMock(upscale=AsyncMock(return_value="https://cdn.test/big.jpg"))
        with patch("app.core.storage.download_file", new=AsyncMock(return_value=b"orig")) as dl, \
             patch("app.core.storage.upload_file", new=AsyncMock(return_value="https://s3/big.jpg")) as up, \
             patch("app.services.myarchitect.get_myarchitect_client", return_value=client), \
             patch("httpx.AsyncClient", return_value=_http_returning(b"bigbytes")):
            out = await media._upscale_render("u1", "renders/u1/a.jpg")

        dl.assert_awaited_once_with("renders/u1/a.jpg")
        assert client.upscale.await_args.kwargs == {"resolution": "4k", "output_format": "jpg"}
        assert out["status"] == "ok" and out["resolution"] == "4k" and out["key"].startswith("renders/u1/")
        assert up.await_args.args[0] == b"bigbytes"

    async def test_a_provider_failure_is_reported(self):
        from app.services.myarchitect import MyArchitectError
        from app.tasks import media

        client = MagicMock(upscale=AsyncMock(side_effect=MyArchitectError("nope", request_id=9)))
        with patch("app.core.storage.download_file", new=AsyncMock(return_value=b"orig")), \
             patch("app.services.myarchitect.get_myarchitect_client", return_value=client):
            out = await media._upscale_render("u1", "renders/u1/a.jpg")
        assert out == {"status": "failed", "error": "nope", "request_id": 9}


class TestUpscaleRoute:
    def _key(self, client):
        return f"renders/{client.user.id}/abc.jpg"

    def test_happy_path_enqueues_and_spends_one_allowance(self, client):
        with patch("app.routers.render.upscale_render.apply_async") as publish:
            res = client.post("/api/v1/render/upscale", json={"render_key": self._key(client)})
        assert res.status_code == 202 and res.json() == {"job_id": publish.call_args.kwargs["task_id"]}
        assert client.db.add.call_args.args[0].id == res.json()["job_id"]
        assert publish.call_args.kwargs["args"] == (str(client.user.id), self._key(client))
        client.db.add.assert_called_once()

    @pytest.mark.parametrize("key", ["renders/someone-else/a.jpg", "render-sources/x/a.jpg", "thumbnails/x.jpg"])
    def test_only_the_callers_own_renders(self, client, key):
        with patch("app.routers.render.upscale_render.apply_async") as publish:
            assert client.post("/api/v1/render/upscale", json={"render_key": key}).status_code == 404
        publish.assert_not_called()

    def test_path_traversal_is_refused(self, client):
        key = f"renders/{client.user.id}/../../secrets.jpg"
        assert client.post("/api/v1/render/upscale", json={"render_key": key}).status_code == 404

    def test_over_the_limit_is_429_and_nothing_is_queued(self, client):
        with patch("app.routers.render.reserve_render", new=AsyncMock(side_effect=BudgetExceededError())), \
             patch("app.routers.render.upscale_render.apply_async") as publish:
            assert client.post("/api/v1/render/upscale", json={"render_key": self._key(client)}).status_code == 429
        publish.assert_not_called()

    def test_off_when_the_render_service_is_off(self, client, monkeypatch):
        from app.routers import render as render_router

        monkeypatch.setattr(render_router.settings, "MYARCHITECT_API_KEY", "")
        assert client.post("/api/v1/render/upscale", json={"render_key": self._key(client)}).status_code == 503


@pytest.mark.parametrize("value", ["[]", "{", '{"x":NaN}', '{"x":1e999}'])
def test_invalid_snapshot_rejected_before_billing(client, value):
    with patch("app.routers.render.reserve_render", new=AsyncMock()) as budget:
        assert _post(client, room_snapshot=value).status_code == 422
        budget.assert_not_awaited()


def test_snapshot_forwarded(client):
    with patch("app.routers.render.upload_file", new=AsyncMock()), \
         patch("app.routers.render.render_room_image.apply_async") as publish:
        assert _post(client, room_snapshot='{"preserveScene":true,"lights":[]}').status_code == 202
        assert publish.call_args.kwargs["args"][5] == {"preserveScene": True, "lights": []}


@pytest.mark.parametrize("suffix", ["source", "snapshot"])
def test_source_owned_and_unavailable_for_legacy(client, suffix):
    client.db.scalar.return_value = None
    url = f"/api/v1/renders/{uuid.uuid4()}/{suffix}"
    assert client.get(url).status_code == 404
    query = client.db.scalar.await_args.args[0]
    sql = str(query)
    assert "room_renders.user_id =" in sql and "render_sources.user_id =" in sql
    assert client.user.id in query.compile().params.values()
    client.db.scalar.return_value = MagicMock(image=b"xyz", content_type="image/png") if suffix == "source" else {"lights": []}
    res = client.get(url)
    assert res.status_code == 200
    assert "no-store" in res.headers["cache-control"]
    if suffix == "source":
        assert res.content == b"xyz"
        assert res.headers["content-type"] == "image/png"
    else:
        assert res.json() == {"lights": []}


@pytest.mark.parametrize("operation", ["relight", "upscale"])
def test_variants_inherit_fidelity_from_saved_snapshot(client, operation):
    client.db.scalar.return_value = {"preserveScene": True}
    body = {"render_key": f"renders/{client.user.id}/test.jpg", "lighting": "golden_light"}
    with patch("app.routers.render._render_room_geometry", new=AsyncMock(return_value=None)), \
         patch(f"app.routers.render.{operation}_render.apply_async") as publish:
        res = client.post(f"/api/v1/render/{operation}", json=body)
    assert res.status_code == 202
    assert publish.call_args.kwargs["kwargs"]["preserve_scene"] is True
