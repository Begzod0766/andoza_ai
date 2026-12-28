"""Anonymous landing API and browser attribution on PostgreSQL."""
from __future__ import annotations

import os
from datetime import date, datetime, timedelta, timezone
from unittest.mock import MagicMock
from uuid import uuid1, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import insert, text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.config import settings
from app.core import request_log, user_events
from app.core.security import create_access_token
from app.main import app
from app.models.user_event import UserEvent
from app.services import landing_funnel
from tests.test_order_cancellation import _as, _user

POST = "/api/v1/events/landing"
GET = "/api/v1/admin/user-events/landing"
BODY = {"browser_id": str(uuid4()), "visit_id": str(uuid4()), "event": "visit"}
ZERO = {"visitors": 0, "draw_open": 0, "draw_start": 0, "store": 0, "ios": 0, "android": 0}


@pytest.fixture(autouse=True)
def isolated_events():
    user_events.drain(10**6)
    yield
    user_events.drain(10**6)
    app.dependency_overrides.clear()


@pytest.fixture
def client():
    return TestClient(app)


def test_landing_queues_only_scoped_anonymous_ids_and_allowed_events(client):
    client.cookies.set("token", create_access_token(str(uuid4())))
    for event in ("visit", "draw_open", "draw_start", "ios_click", "android_click"):
        r = client.post(POST, json={**BODY, "event": event})
        assert r.status_code == 202 and r.json() == {"accepted": 1}
    client.post(POST, json={**BODY, "test": True})
    rows = user_events.drain()
    assert [row["name"] for row in rows] == [
        "lp_visit", "lp_draw_open", "lp_draw_start", "lp_ios_click", "lp_android_click", "lp_qa_visit",
    ]
    assert all(row["user_id"] is None and row["platform"] == "web" for row in rows)
    assert all(set(row["props"]) == {"browser_id"} for row in rows)
    assert len({row["session_id"] for row in rows}) == len({row["props"]["browser_id"] for row in rows}) == 1
    assert BODY["browser_id"] not in str(rows) and BODY["visit_id"] not in str(rows)
    # A Studio batch cannot write funnel rows or attach a browser ID.
    r = client.post("/api/v1/events", json={
        "session_id": BODY["visit_id"], "events": [{"name": row["name"]} for row in rows],
    })
    assert r.json() == {"accepted": 0} and user_events.pending() == 0


@pytest.mark.parametrize("override", [
    {"browser_id": "12345"}, {"visit_id": str(uuid1())}, {"event": "studio_opened"},
    {"event": "lp_visit"}, {"test": "false"}, {"test": 1}, {"user_id": str(uuid4())}, {"props": {}},
])
def test_invalid_input_is_never_queued(client, override):
    assert client.post(POST, json={**BODY, **override}).status_code == 422
    assert user_events.pending() == 0


def test_opt_out_and_kill_switch(client, monkeypatch):
    for header in ("DNT", "Sec-GPC"):
        assert client.post(POST, headers={header: "1"}, json=BODY).json() == {"accepted": 0}
    monkeypatch.setattr(settings, "USER_EVENTS_ENABLED", False)
    assert client.post(POST, json=BODY).json() == {"accepted": 0}
    assert user_events.pending() == 0


def test_request_log_never_reattaches_a_signed_in_user_to_landing(client):
    request_log.drain(10**6)
    client.cookies.set("token", create_access_token(str(uuid4())))
    assert client.post(POST, json=BODY).status_code == 202
    assert client.post(POST, json=BODY, headers={"DNT": "1"}).json() == {"accepted": 0}
    assert client.post(POST, json={}).status_code == 422
    assert request_log.pending() == 0
    # The exception is specific to anonymous collection, even for signed-in clients.
    _as(_user(is_admin=False))
    assert client.get(GET).status_code == 403
    assert [row["route"] for row in request_log.drain()] == [GET]


def test_shares_studio_ip_limit(client, monkeypatch):
    monkeypatch.setattr("app.routers.events._LIMIT", 1)
    assert client.post(POST, json=BODY).status_code == 202
    r = client.post("/api/v1/events", json={"session_id": BODY["visit_id"], "events": [{"name": "studio_opened"}]})
    assert r.status_code == 429
    assert client.post(POST, json=BODY).status_code == 429
    assert user_events.pending() == 1


def test_report_requires_admin(client):
    assert client.get(GET).status_code == 401
    _as(_user(is_admin=False))
    assert client.get(GET).status_code == 403


@pytest.mark.parametrize("days", ["0", "2", "8", "91", "all"])
def test_rejects_invalid_days(client, days):
    _as(_user(is_admin=True))
    assert client.get(GET, params={"days": days}).status_code == 422


@pytest.mark.parametrize("days", [None, 1, 7, 30, 90])
def test_aggregate_contract_empty_days_and_disabled_state(client, days, monkeypatch):
    monkeypatch.setattr(settings, "USER_EVENTS_ENABLED", False)
    result = MagicMock()
    result.mappings.return_value = [{"date": None, **ZERO}]
    _as(_user(is_admin=True), result)
    r = client.get(GET, params={} if days is None else {"days": days})
    assert r.status_code == 200, r.text
    report = r.json()
    since = date.fromisoformat(report["since"])
    n = days or 7
    daily = [{"date": (since + timedelta(days=i)).isoformat(), **ZERO} for i in range(n)]
    assert report == {
        **ZERO, "days": n, "enabled": False, "since": daily[0]["date"], "until": daily[-1]["date"], "daily": daily,
    }


async def test_postgres_paired_distinct_counts_and_landing_day(monkeypatch):
    """Use CI's migrated DB or a local temporary PG. All rows live in a temp table."""
    url = os.getenv("LANDING_PG_TEST_URL") or os.getenv("DATABASE_URL")
    if not url or url == "postgresql+asyncpg://test:test@localhost/test":
        pytest.skip("requires a migrated PostgreSQL test DB")
    now = datetime(2026, 12, 28, 19, 5, tzinfo=timezone.utc)  # 00:05 Dec 29 in Tashkent
    yesterday = now - timedelta(minutes=7)
    today = now - timedelta(minutes=3)
    first = now - timedelta(days=6, minutes=5)  # exactly midnight at window start
    a, b, c = uuid4(), uuid4(), uuid4()
    tab, other, stale = uuid4(), uuid4(), uuid4()

    def event(browser, visit, action, stamp, *, test=False):
        landing_funnel.record(action, browser_id=browser, visit_id=visit, test=test)
        return {**user_events.drain()[0], "created_at": stamp}

    rows = [
        event(a, tab, "visit", yesterday),
        event(a, tab, "draw_open", yesterday - timedelta(seconds=3)),  # out of order
        event(a, tab, "draw_start", today),  # belongs to yesterday
        event(a, tab, "ios_click", today),
        event(a, tab, "ios_click", today),
        event(a, tab, "android_click", today),
        event(a, other, "visit", today),  # returning browser
        event(b, other, "visit", today),
        event(b, other, "android_click", today),
        event(b, other, "draw_start", today - timedelta(minutes=1)),  # too early
        event(b, tab, "draw_open", today),  # wrong browser for this tab
        event(a, uuid4(), "draw_start", today),  # no matching visit in this tab
        event(c, stale, "visit", first),
        event(c, stale, "visit", first + timedelta(minutes=5)),
        event(c, stale, "draw_open", first + timedelta(minutes=30)),
        event(c, stale, "draw_start", first + timedelta(minutes=30, seconds=1)),
        event(c, stale, "ios_click", first + timedelta(days=1)),
        event(uuid4(), uuid4(), "visit", first - timedelta(seconds=1)),
        event(uuid4(), uuid4(), "visit", now + timedelta(seconds=1)),
        event(b, other, "ios_click", today, test=True),  # no matching QA visit
        event(c, tab, "visit", today, test=True),
        event(c, tab, "draw_start", today, test=True),
    ]
    engine = create_async_engine(url)
    try:
        async with AsyncSession(engine) as db:
            await db.execute(text(
                "CREATE TEMP TABLE user_events (LIKE public.user_events INCLUDING IDENTITY INCLUDING DEFAULTS) "
                "ON COMMIT DROP"
            ))
            await db.execute(insert(UserEvent), rows)
            report = await landing_funnel.report(db, days=7, test=False, now=now)
            assert report.model_dump(exclude={"daily"}) == {
                "enabled": True, "days": 7, "since": date(2026, 12, 23), "until": date(2026, 12, 29),
                "visitors": 3, "draw_open": 2, "draw_start": 1, "store": 2, "ios": 1, "android": 2,
            }
            assert report.daily[0].model_dump() == {
                **ZERO, "date": date(2026, 12, 23), "visitors": 1, "draw_open": 1,
            }
            assert all(day.visitors == 0 for day in report.daily[1:5])
            assert report.daily[-2].model_dump() == {"date": date(2026, 12, 28), **dict.fromkeys(ZERO, 1)}
            assert report.daily[-1].model_dump() == {
                **ZERO, "date": date(2026, 12, 29), "visitors": 2, "android": 1, "store": 1,
            }
            single = await landing_funnel.report(db, days=1, test=False, now=now)
            assert single.daily == report.daily[-1:]
            qa = await landing_funnel.report(db, days=1, test=True, now=now)
            assert qa.daily[0].model_dump() == {
                **ZERO, "date": date(2026, 12, 29), "visitors": 1, "draw_start": 1,
            }
            monkeypatch.setattr(settings, "USER_EVENTS_RETENTION_DAYS", 1)
            shorter = await landing_funnel.report(db, days=7, test=False, now=now)
            assert shorter.visitors == 2 and shorter.daily[0].visitors == 0
    finally:
        await engine.dispose()
