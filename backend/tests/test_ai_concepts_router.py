"""The three-variant endpoints: who may start one, the daily pool, polling, retries, stale sets."""
from __future__ import annotations

import datetime
import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.api.v1.deps import get_current_active_user
from app.config import settings
from app.database import get_db
from app.main import app
from app.models.ai_concept import AiConceptSet
from app.routers import ai_concepts as rc
from app.services.llm import BudgetExceededError

ROOM_ID = uuid.uuid4()
NOW = datetime.datetime.now(datetime.timezone.utc)


def _row(user_id, **kw):
    row = AiConceptSet(id=uuid.uuid4(), user_id=user_id, room_id=ROOM_ID, prompt="yorug' yotoqxona", **kw)
    row.created_at = kw.pop("created_at", NOW) if "created_at" in kw else NOW
    row.updated_at = row.created_at
    return row


def _variant(kind, status="ready", **kw):
    return {"kind": kind, "status": status, "name": kind, "idea": "i", "palette": ["#ffffff"],
            "image_key": f"ai-inspiration/r/s/{kind}.jpg", "plan": {"title": kind}, "price_uzs": 100,
            "error": None, "concept": {"image_prompt": "SECRET english prompt"}, **kw}


@pytest.fixture
def env(monkeypatch):
    monkeypatch.setattr(settings, "AI_FEATURES_ENABLED", True)
    monkeypatch.setattr(settings, "AI_CONCEPT_DAILY_LIMIT", 5)
    monkeypatch.setattr(settings, "OPENAI_API_KEY", "sk-test")
    user = MagicMock(id=uuid.uuid4(), is_active=True, is_admin=False, is_guest=False)
    stored: dict = {}
    db = AsyncMock()
    db.add = MagicMock(side_effect=lambda row: stored.__setitem__(row.id, row))
    db.get = AsyncMock(side_effect=lambda model, key: stored.get(key))
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_current_active_user] = lambda: user
    m = SimpleNamespace(
        user=user, db=db, stored=stored,
        owned=AsyncMock(return_value=SimpleNamespace(id=ROOM_ID)),
        budget=AsyncMock(), enqueue=MagicMock(), retry=MagicMock(),
    )
    with patch("app.routers.ai_concepts._get_owned_room", new=m.owned), \
         patch("app.routers.ai_concepts.check_and_increment_budget_for", new=m.budget), \
         patch("app.routers.ai_concepts._enqueue_set", new=m.enqueue), \
         patch("app.routers.ai_concepts._enqueue_retry", new=m.retry):
        yield TestClient(app, raise_server_exceptions=False), m
    app.dependency_overrides.clear()


URL = f"/api/v1/rooms/{ROOM_ID}/ai-concepts"


def test_start_charges_once_and_enqueues(env):
    client, m = env
    res = client.post(URL, json={"prompt": "yorug' yotoqxona", "room_type": "yotoqxona"})
    assert res.status_code == 202
    body = res.json()
    assert body["status"] == "running" and body["variants"] == []
    m.budget.assert_awaited_once_with(str(m.user.id), "ai_concept", 5)
    m.enqueue.assert_called_once_with(body["id"])


def test_guest_is_refused(env):
    client, m = env
    m.user.is_guest = True
    res = client.post(URL, json={"prompt": "yorug' yotoqxona"})
    assert res.status_code == 403
    m.budget.assert_not_awaited()


def test_someone_elses_room_is_404_and_costs_nothing(env):
    client, m = env
    m.owned.side_effect = HTTPException(status_code=404, detail="Room not found")
    assert client.post(URL, json={"prompt": "yorug' yotoqxona"}).status_code == 404
    m.budget.assert_not_awaited()


def test_limit_spent_is_429_with_its_code(env):
    client, m = env
    m.budget.side_effect = BudgetExceededError()
    res = client.post(URL, json={"prompt": "yorug' yotoqxona"})
    assert res.status_code == 429 and res.json()["detail"]["code"] == "ai_concepts_limit"
    m.enqueue.assert_not_called()


def test_admin_has_no_limit(env):
    client, m = env
    m.user.is_admin = True
    assert client.post(URL, json={"prompt": "yorug' yotoqxona"}).status_code == 202
    m.budget.assert_not_awaited()


def test_limit_zero_turns_it_off(env, monkeypatch):
    client, m = env
    monkeypatch.setattr(settings, "AI_CONCEPT_DAILY_LIMIT", 0)
    res = client.post(URL, json={"prompt": "yorug' yotoqxona"})
    assert res.status_code == 503 and res.json()["detail"]["code"] == "ai_concepts_off"
    m.budget.assert_not_awaited()


def test_no_image_key_turns_it_off(env, monkeypatch):
    client, m = env
    monkeypatch.setattr(settings, "OPENAI_API_KEY", "")
    assert client.post(URL, json={"prompt": "yorug' yotoqxona"}).json()["detail"]["code"] == "ai_concepts_off"


def test_previous_set_fills_avoid(env):
    client, m = env
    prev = _row(m.user.id, variants=[_variant("safe"), _variant("bold")])
    m.stored[prev.id] = prev
    body = client.post(URL, json={"prompt": "yorug' yotoqxona", "previous_set_id": str(prev.id)}).json()
    new = m.stored[uuid.UUID(body["id"])]
    assert [a["name"] for a in new.avoid] == ["safe", "bold"]


def test_poll_hides_the_image_prompt_and_gives_urls(env):
    client, m = env
    row = _row(m.user.id, variants=[_variant("safe")], status="done")
    m.stored[row.id] = row
    res = client.get(f"/api/v1/ai-concepts/{row.id}")
    assert res.status_code == 200
    assert "SECRET" not in res.text and "concept" not in res.json()["variants"][0]
    assert res.json()["variants"][0]["image_url"].endswith("ai-inspiration/r/s/safe.jpg")


def test_poll_of_someone_elses_set_is_404(env):
    client, m = env
    row = _row(uuid.uuid4())
    m.stored[row.id] = row
    assert client.get(f"/api/v1/ai-concepts/{row.id}").status_code == 404


def test_stale_running_set_becomes_failed_cards():
    old = NOW - datetime.timedelta(minutes=6)
    row = _row(uuid.uuid4(), variants=[_variant("safe"), _variant("bold", status="drawing")])
    row.created_at = row.updated_at = old
    assert rc.settle_stale(row, NOW)
    assert row.status == "done"
    assert [v["status"] for v in row.variants] == ["ready", "failed"]


def test_running_set_with_recent_progress_is_not_stale():
    row = _row(uuid.uuid4(), variants=[_variant("bold", status="drawing")])
    row.created_at = NOW - datetime.timedelta(minutes=8)
    row.updated_at = NOW - datetime.timedelta(minutes=1)
    assert not rc.settle_stale(row, NOW)


def test_retry_only_a_failed_card_twice_and_free(env):
    client, m = env
    row = _row(m.user.id, variants=[_variant("safe"), _variant("bold", status="failed", error="x")], status="done")
    m.stored[row.id] = row
    url = f"/api/v1/ai-concepts/{row.id}/variants/bold/retry"
    assert client.post(f"/api/v1/ai-concepts/{row.id}/variants/safe/retry").status_code == 409
    assert client.post(url).status_code == 202
    assert row.variants[1]["status"] == "pending" and row.status == "running"
    m.retry.assert_called_once_with(str(row.id), "bold")
    row.variants = [row.variants[0], {**row.variants[1], "status": "failed"}]
    assert client.post(url).status_code == 202
    row.variants = [row.variants[0], {**row.variants[1], "status": "failed"}]
    assert client.post(url).status_code == 409
    m.budget.assert_not_awaited()


def test_latest_is_204_when_none(env):
    client, m = env
    m.db.execute = AsyncMock(return_value=MagicMock(scalar_one_or_none=lambda: None))
    assert client.get(f"/api/v1/rooms/{ROOM_ID}/ai-concepts/latest").status_code == 204


def test_latest_returns_the_set(env):
    client, m = env
    row = _row(m.user.id, variants=[_variant("safe")], status="done")
    m.db.execute = AsyncMock(return_value=MagicMock(scalar_one_or_none=lambda: row))
    res = client.get(f"/api/v1/rooms/{ROOM_ID}/ai-concepts/latest")
    assert res.status_code == 200 and res.json()["id"] == str(row.id)
    m.budget.assert_not_awaited()


def test_a_style_card_s_set_keeps_the_style(env):
    client, m = env
    body = client.post(URL, json={"prompt": "Skandinav", "style_id": "skandinav", "style_note": "Och yog'och."}).json()
    assert m.stored[uuid.UUID(body["id"])].style == {"id": "skandinav", "note": "Och yog'och."}
    body = client.post(URL, json={"prompt": "Skandinav", "style_id": "nope"}).json()
    assert m.stored[uuid.UUID(body["id"])].style is None
