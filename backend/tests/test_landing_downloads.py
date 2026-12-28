"""Admin permissions, strict official report input and transactional corrections."""
from __future__ import annotations

import os
from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.api.v1.deps import get_current_active_user
from app.database import get_db
from app.main import app
from app.routers import landing_downloads
from app.services.landing_funnel import date_range
from tests.test_order_cancellation import _as, _user

PATH = "/api/v1/admin/user-events/landing/downloads"
NOW = datetime(2026, 12, 28, 19, 1, tzinfo=timezone.utc)  # Dec 29 in Tashkent
FIRST, TODAY = date_range(90, NOW)
ROW = {"date": "2026-12-29", "platform": "ios", "downloads": 0}


@pytest.fixture(autouse=True)
def fixed_days(monkeypatch):
    monkeypatch.setattr(landing_downloads, "date_range", lambda days: date_range(days, NOW))
    yield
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


@pytest.mark.parametrize("query", ["?days=0", "?days=14", "?days=91", "?days=1.0", "?campaign=other"])
def test_unknown_queries_rejected(client, query):
    db = _as(_user(is_admin=True))
    assert client.get(PATH + query).status_code == 422
    db.execute.assert_not_awaited()


@pytest.mark.parametrize("days", [None, 1, 7, 30, 90])
def test_calendar_days_without_reports_are_omitted(client, days):
    result = MagicMock()
    result.mappings.return_value.all.return_value = []
    _as(_user(is_admin=True), result)
    r = client.get(PATH, params={} if days is None else {"days": days})
    assert r.status_code == 200, r.text
    n = days or 7
    assert r.json() == {
        "days": n, "since": (TODAY - timedelta(days=n - 1)).isoformat(), "until": "2026-12-29", "rows": [],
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
    rows = [
        {"date": (FIRST + timedelta(days=i)).isoformat(), "platform": platform, "downloads": 10_000_000}
        for i in range(90) for platform in ("ios", "android")
    ]
    assert client.put(PATH, json={"rows": rows}).json() == {"saved": 180}
    db.execute.assert_awaited_once()


async def test_postgres_replacing_and_removing_only_supplied_cells():
    url = os.getenv("LANDING_PG_TEST_URL") or os.getenv("DATABASE_URL")
    if not url or url == "postgresql+asyncpg://test:test@localhost/test":
        pytest.skip("requires a migrated PostgreSQL test DB")
    engine = create_async_engine(url)
    try:
        async with AsyncSession(engine) as db:
            await db.execute(text(
                "CREATE TEMP TABLE landing_downloads (LIKE public.landing_downloads INCLUDING ALL) ON COMMIT DROP"
            ))
            app.dependency_overrides[get_current_active_user] = lambda: _user(is_admin=True)
            app.dependency_overrides[get_db] = lambda: db
            async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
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
    finally:
        await engine.dispose()
