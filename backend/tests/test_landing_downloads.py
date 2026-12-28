"""Admin permissions, strict official report input and transactional corrections."""
from __future__ import annotations

import os
from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock, Mock

import pytest
from fastapi.testclient import TestClient
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.api.v1.deps import get_current_active_user
from app.database import get_db
from app.main import app
from app.routers import landing_downloads
from app.services import store_reports
from app.services.landing_funnel import date_range
from app.tasks import store_downloads
from tests.test_order_cancellation import _as, _user

PATH = "/api/v1/admin/user-events/landing/downloads"
NOW = datetime(2026, 12, 28, 19, 1, tzinfo=timezone.utc)  # Dec 29 in Tashkent
FIRST, TODAY = date_range(90, NOW)
ROW = {"date": "2026-12-29", "platform": "ios", "downloads": 0}


@pytest.fixture(autouse=True)
def fixed_days(monkeypatch):
    monkeypatch.setattr(landing_downloads, "date_range", lambda days: date_range(days, NOW))
    monkeypatch.setattr(store_downloads, "date_range", lambda days: date_range(days, NOW))
    monkeypatch.setattr(store_reports, "fetch_store", Mock())
    yield store_reports
    app.dependency_overrides.clear()


@pytest.fixture
def client():
    return TestClient(app)


def test_reports_and_changes_both_require_admin(client):
    for expected in (401, 403):
        if expected == 403:
            _as(_user(is_admin=False))
        assert client.get(PATH).status_code == expected
        assert client.put(PATH, json={"rows": [ROW]}).status_code == expected
        assert client.post(PATH + "/sync").status_code == expected


@pytest.mark.parametrize("query", ["?days=0", "?days=14", "?days=91", "?days=1.0", "?campaign=other"])
def test_unknown_queries_rejected(client, query):
    db = _as(_user(is_admin=True))
    assert client.get(PATH + query).status_code == 422
    db.execute.assert_not_awaited()


@pytest.mark.parametrize("days", [None, 1, 7, 30, 90])
def test_calendar_days_without_reports_are_omitted(client, days):
    result = MagicMock()
    result.scalars.return_value.all.return_value = []
    _as(_user(is_admin=True), result, result, result)
    r = client.get(PATH, params={} if days is None else {"days": days})
    assert r.status_code == 200, r.text
    n = days or 7
    assert r.json() == {
        "days": n, "since": (TODAY - timedelta(days=n - 1)).isoformat(), "until": "2026-12-29", "rows": [],
        "imported": [], "overall": [],
        "sync": [
            {"platform": p, "status": "pending", "reason": "pending",
             "checked_at": None, "synced_at": None} for p in ("ios", "android")
        ],
    }


@pytest.mark.parametrize("body", [
    {"rows": []}, {"rows": [ROW] * 181}, {"rows": [ROW], "source": "clicks"},
    {"rows": [ROW, {**ROW, "downloads": None}]},
    {"rows": [{"date": ROW["date"], "platform": "ios"}]},
    *({"rows": [{**ROW, **extra}]} for extra in [
        {"date": (FIRST - timedelta(days=1)).isoformat()}, {"date": "2026-12-30"},
        {"date": "2026-12-29T00:00:00"}, {"date": 1798502400}, {"date": "20261229"},
        {"date": "2026-11-31"}, {"platform": "web"}, {"campaign": "other"}, {"user_id": "abc"},
        {"downloads": True}, {"downloads": "1"}, {"downloads": 1.0}, {"downloads": -1}, {"downloads": 10_000_001},
    ]),
])
def test_bad_changes_rejected_before_any_write(client, body):
    db = _as(_user(is_admin=True))
    assert client.put(PATH, json=body).status_code == 422
    db.execute.assert_not_awaited()


def test_all_180_cells_can_be_saved_in_one_batch(client):
    db = _as(_user(is_admin=True), None)
    db.scalar.return_value = None
    rows = [
        {"date": (FIRST + timedelta(days=i)).isoformat(), "platform": platform, "downloads": 10_000_000}
        for i in range(90) for platform in ("ios", "android")
    ]
    assert client.put(PATH, json={"rows": rows}).json() == {"saved": 180}
    db.execute.assert_awaited_once()


def test_manual_sync_enqueues_both_once_and_rate_limits_across_admins(client, monkeypatch):
    publish = Mock()
    monkeypatch.setattr(store_downloads.sync_store_downloads, "apply_async", publish)
    _as(_user(is_admin=True))
    r = client.post(PATH + "/sync")
    assert r.status_code == 202 and r.json() == {"queued": True}
    _as(_user(is_admin=True))
    limited = client.post(PATH + "/sync")
    assert limited.status_code == 429 and int(limited.headers["retry-after"]) > 0
    assert [call.kwargs["args"] for call in publish.call_args_list] == [("ios",), ("android",)]


def test_queue_failure_still_attempts_other_platform_and_hides_errors(client, monkeypatch):
    publish = Mock(side_effect=[RuntimeError("sensitive"), None])
    monkeypatch.setattr(store_downloads.sync_store_downloads, "apply_async", publish)
    _as(_user(is_admin=True))
    r = client.post(PATH + "/sync")
    assert r.status_code == 503 and "sensitive" not in r.text
    assert publish.call_count == 2


def test_no_manual_sync_if_cooldown_unavailable(client, monkeypatch, fake_redis):
    enqueue = Mock()
    monkeypatch.setattr(landing_downloads, "enqueue_both", enqueue)
    fake_redis.connected = False
    _as(_user(is_admin=True))
    assert client.post(PATH + "/sync").status_code == 503
    enqueue.assert_not_called()


@pytest.fixture
async def reports_db():
    url = os.getenv("LANDING_PG_TEST_URL") or os.getenv("DATABASE_URL")
    if not url or url == "postgresql+asyncpg://test:test@localhost/test":
        pytest.skip("requires a migrated PostgreSQL test DB")
    engine = create_async_engine(url)
    try:
        async with AsyncSession(engine) as db:
            for table in ("landing_downloads", "store_downloads", "store_sync"):
                await db.execute(text(f"CREATE TEMP TABLE {table} (LIKE public.{table} INCLUDING ALL) ON COMMIT DROP"))
            app.dependency_overrides[get_current_active_user] = lambda: _user(is_admin=True)
            app.dependency_overrides[get_db] = lambda: db
            async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
                yield client, await db.connection()
    finally:
        await engine.dispose()


async def test_postgres_replacing_and_removing_only_supplied_cells(reports_db):
    client, _ = reports_db
    first = {**ROW, "date": FIRST.isoformat(), "downloads": 12}
    android = {**ROW, "platform": "android", "downloads": 43}
    data = {"rows": [ROW, android, first]}
    for _ in range(2):
        assert (await client.put(PATH, json=data)).json() == {"saved": 3}
    assert (await client.get(PATH + "?days=90")).json()["rows"] == [first, android, ROW]
    assert (await client.get(PATH + "?days=1")).json()["rows"] == [android, ROW]
    corrected = {**ROW, "downloads": 17}
    changes = {"rows": [corrected, {**android, "downloads": None}]}
    for _ in range(2):
        assert (await client.put(PATH, json=changes)).json() == {"saved": 2}
    assert (await client.get(PATH + "?days=90")).json()["rows"] == [first, corrected]
    invalid = {"rows": [ROW, {**android, "downloads": -1}]}
    assert (await client.put(PATH, json=invalid)).status_code == 422
    assert (await client.get(PATH)).json()["rows"] == [corrected]


async def test_postgres_confirmed_days_manual_protection_and_independent_status(reports_db, fixed_days):
    client, conn = reports_db
    assert [s["status"] for s in (await client.get(PATH)).json()["sync"]] == ["pending", "pending"]
    manual = {**ROW, "date": FIRST.isoformat(), "downloads": 12}
    assert (await client.put(PATH, json={"rows": [manual, ROW]})).status_code == 200
    fixed_days.fetch_store.side_effect = [
        store_reports.StoreResult({TODAY: 52}, {TODAY: 8}, "ok"),
        store_reports.StoreResult({TODAY: 0}, {}, "partial", "pending"),
        RuntimeError("secret"),
        store_reports.StoreResult({TODAY: 65}, {}, "ok"),
    ]
    await conn.execute(text(
        "INSERT INTO store_downloads (date,platform,downloads,from_console) VALUES (:day,'android',3,true)"
    ), {"day": TODAY})
    assert (await client.get(PATH)).json()["overall"][0]["from_console"] is True
    for platform in ("ios", "android"):
        await store_downloads._save(conn, platform, store_downloads._pull(platform))
    fixed_days.fetch_store.assert_called_with("android", FIRST, TODAY)
    report = (await client.get(PATH + "?days=90")).json()
    assert report["rows"] == [manual, {**ROW, "downloads": 8}]
    assert report["imported"] == [{"date": ROW["date"], "platform": "ios"}]
    assert report["overall"] == [
        {**ROW, "platform": "android", "from_console": False}, {**ROW, "downloads": 52, "from_console": False},
    ]
    apple, google = report["sync"]
    assert apple["status"] == "ok" and apple["checked_at"] and apple["synced_at"]
    assert google["status"] == "partial" and google["reason"] == "pending"
    for value in (None, 37):
        changes = [{"date": FIRST.isoformat(), "platform": "ios", "downloads": 3}, {**ROW, "downloads": value}]
        assert (await client.put(PATH, json={"rows": changes})).status_code == 409
    await store_downloads._save(conn, "ios", store_downloads._pull("ios"))
    failed = (await client.get(PATH + "?days=90")).json()
    assert failed["rows"] == report["rows"] and failed["overall"] == report["overall"]
    assert failed["sync"][0]["status"] == "error" and failed["sync"][0]["reason"] == "unavailable"
    assert failed["sync"][0]["synced_at"] == apple["synced_at"] and "secret" not in str(failed)
    assert failed["sync"][1] == google
    await store_downloads._save(conn, "ios", store_downloads._pull("ios"))
    later = (await client.get(PATH + "?days=90")).json()
    assert later["rows"] == report["rows"] and later["overall"][-1]["downloads"] == 65
