"""Studio user events (spec 2026-12-09-studio-user-events-design): the
sanitiser, the queue/writer, POST /events, the admin summary, retention."""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.dialects import postgresql

import celery_app
from app.core import user_events
from app.core.security import create_access_token
from app.main import app
from app.tasks import maintenance
from tests.test_order_cancellation import _Result, _as, _user
from tests.test_request_log import _Rows, _sql

SID = "3f2a9c1e-7b44-4d0a-9a55-1c2d3e4f5a6b"


@pytest.fixture(autouse=True)
def empty_queue():
    user_events.drain(10**6)
    yield
    user_events.drain(10**6)


@pytest.fixture
def client():
    yield TestClient(app)
    app.dependency_overrides.clear()


def _post(client, events, **kw):
    return client.post("/api/v1/events", json={"session_id": SID, "events": events, **kw.pop("body", {})}, **kw)


# ── sanitiser ────────────────────────────────────────────────────────────────

def test_known_name_with_clean_props_is_kept():
    assert user_events.clean_props({"kind": "sofa", "count": 3, "mode": "3d"}) == {"kind": "sofa", "count": 3, "mode": "3d"}


@pytest.mark.parametrize("props", [
    {"phone": "+998901234567"},          # key not on the whitelist
    {"email": "a@b.uz"},
    {"url": "https://x.uz/?q=1"},
    {"note": "salom dunyo"},
])
def test_keys_off_the_whitelist_are_dropped(props):
    assert user_events.clean_props(props) == {}


@pytest.mark.parametrize("value", [
    "salom dunyo",                 # text with a space
    "a@b.uz",                      # email
    "+998901234567",               # phone
    "https://x.uz/a?b=1",          # URL
    "x" * 41,                      # too long
    "Привет",                      # not a slug
    {"a": 1},                      # nested
    [1, 2],
    None,
    1.5,
    10**9,                         # out of the count range
    -1,
])
def test_whitelisted_key_with_a_risky_value_is_dropped(value):
    assert user_events.clean_props({"kind": value, "count": value}) == {}


def test_props_are_capped_to_a_few_keys():
    props = {k: 1 for k in ("count", "items", "rooms", "walls", "doors", "windows", "surfaces", "kind")}
    assert len(user_events.clean_props(props)) <= user_events.MAX_PROPS


def test_non_dict_props_become_empty():
    assert user_events.clean_props("kind") == {}
    assert user_events.clean_props(None) == {}


# ── POST /events ─────────────────────────────────────────────────────────────

def test_a_guest_batch_is_queued_with_name_platform_session_and_no_user(client):
    r = _post(client, [{"name": "studio_opened"}, {"name": "item_placed", "props": {"kind": "sofa", "count": 2}}])
    assert r.status_code == 202, r.text
    assert r.json() == {"accepted": 2}
    rows = user_events.drain()
    assert [x["name"] for x in rows] == ["studio_opened", "item_placed"]
    assert rows[1]["props"] == {"kind": "sofa", "count": 2}
    assert all(x["user_id"] is None and x["session_id"] == SID and x["platform"] == "web" for x in rows)


def test_a_valid_token_attaches_the_user_without_a_db_read(client):
    uid = uuid.uuid4()
    token = create_access_token(str(uid))
    r = _post(client, [{"name": "estimate_opened"}], headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 202
    assert user_events.drain()[0]["user_id"] == uid


def test_the_studio_cookie_token_also_works(client):
    uid = uuid.uuid4()
    client.cookies.set("token", create_access_token(str(uid)))
    _post(client, [{"name": "estimate_opened"}])
    assert user_events.drain()[0]["user_id"] == uid


def test_a_bad_token_is_just_a_guest(client):
    _post(client, [{"name": "studio_opened"}], headers={"Authorization": "Bearer nonsense"})
    assert user_events.drain()[0]["user_id"] is None


def test_unknown_names_are_dropped_not_rejected(client):
    r = _post(client, [{"name": "hack_the_planet"}, {"name": "studio_opened"}])
    assert r.status_code == 202 and r.json() == {"accepted": 1}
    assert [x["name"] for x in user_events.drain()] == ["studio_opened"]


def test_risky_props_never_reach_the_queue(client):
    _post(client, [{"name": "room_edit_saved", "props": {"phone": "+998901234567", "kind": "a@b.uz", "count": 4}}])
    assert user_events.drain()[0]["props"] == {"count": 4}


def test_too_many_events_is_422(client):
    assert _post(client, [{"name": "studio_opened"}] * (user_events.MAX_BATCH + 1)).status_code == 422


def test_empty_batch_is_422(client):
    assert _post(client, []).status_code == 422


@pytest.mark.parametrize("sid", ["", "x", "has space and stuff!!", "a" * 65])
def test_a_bad_session_id_is_422(client, sid):
    r = client.post("/api/v1/events", json={"session_id": sid, "events": [{"name": "studio_opened"}]})
    assert r.status_code == 422


def test_do_not_track_stores_nothing(client):
    for header in ({"DNT": "1"}, {"Sec-GPC": "1"}):
        r = _post(client, [{"name": "studio_opened"}], headers=header)
        assert r.status_code == 202 and r.json() == {"accepted": 0}
    assert user_events.pending() == 0


def test_disabled_stores_nothing(client, monkeypatch):
    monkeypatch.setattr(user_events.settings, "USER_EVENTS_ENABLED", False)
    assert _post(client, [{"name": "studio_opened"}]).json() == {"accepted": 0}
    assert user_events.pending() == 0


def test_rate_limited_per_ip(client, monkeypatch):
    monkeypatch.setattr("app.routers.events._LIMIT", 3)
    codes = [_post(client, [{"name": "studio_opened"}]).status_code for _ in range(5)]
    assert codes == [202, 202, 202, 429, 429]


def test_a_redis_outage_does_not_break_tracking(client, fake_redis):
    fake_redis.connected = False
    assert _post(client, [{"name": "studio_opened"}]).status_code == 202
    assert user_events.pending() == 1


# ── queue / writer ───────────────────────────────────────────────────────────

def test_the_queue_is_bounded():
    for i in range(user_events._QUEUE_MAX + 5):
        user_events.record({"name": "studio_opened", "i": i})
    assert user_events.pending() == user_events._QUEUE_MAX


async def test_flush_writes_in_batches_and_drops_a_failed_one():
    for _ in range(user_events._BATCH + 3):
        user_events.record({"name": "studio_opened"})
    seen = []

    class _Session:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def execute(self, stmt, rows):
            seen.append(len(rows))
            if len(seen) == 1:
                raise RuntimeError("db down")

        commit = AsyncMock()

    assert await user_events.flush(session_factory=_Session) == 3
    assert seen == [user_events._BATCH, 3]
    assert user_events.pending() == 0


# ── admin summary ────────────────────────────────────────────────────────────

def test_summary_needs_admin(client):
    _as(_user(is_admin=False))
    assert client.get("/api/v1/admin/user-events/summary").status_code == 403


def test_summary_counts_per_name(client):
    db = _as(
        _user(is_admin=True),
        _Rows(one=(120, 9, 14)),
        _Rows(all_=[("item_placed", 80, 6, 9), ("studio_opened", 40, 9, 14)]),
    )
    r = client.get("/api/v1/admin/user-events/summary?hours=48")
    assert r.status_code == 200, r.text
    body = r.json()
    assert (body["total"], body["users"], body["sessions"]) == (120, 9, 14)
    assert body["events"][0] == {"name": "item_placed", "count": 80, "users": 6, "sessions": 9}
    assert "GROUP BY user_events.name" in _sql(db, 1)


@pytest.mark.parametrize("hours", [0, 24 * 90 + 1])
def test_summary_hours_are_bounded(client, hours):
    _as(_user(is_admin=True))
    assert client.get(f"/api/v1/admin/user-events/summary?hours={hours}").status_code == 422


# ── retention ────────────────────────────────────────────────────────────────

def test_cleanup_deletes_in_batches_past_retention():
    now = datetime(2026, 12, 20, tzinfo=timezone.utc)
    sql = str(maintenance.old_user_events_delete(now - timedelta(days=90)).compile(
        dialect=postgresql.dialect(), compile_kwargs={"literal_binds": True}))
    assert "DELETE FROM user_events WHERE user_events.id IN" in sql
    assert "user_events.created_at < '2026-09-21" in sql
    assert "LIMIT 10000" in sql


async def test_cleanup_runs_until_a_short_batch():
    counts = iter([10_000, 7])

    class _Session:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def execute(self, stmt):
            return SimpleNamespace(rowcount=next(counts))

        commit = AsyncMock()

    out = await maintenance.cleanup_user_events_async(
        now=datetime(2026, 12, 20, tzinfo=timezone.utc), session_factory=_Session)
    assert out == {"deleted": 10_007}


def test_retention_default_is_90_days():
    assert user_events.settings.USER_EVENTS_RETENTION_DAYS == 90


def test_beat_runs_the_cleanup_daily():
    entry = celery_app.app.conf.beat_schedule["cleanup-user-events"]
    assert entry["task"] == "app.tasks.maintenance.cleanup_user_events"
