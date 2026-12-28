"""Worker scheduling, bounded retries, provider validation and per-store exclusion."""
from __future__ import annotations

import os
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, Mock

import pytest
from celery.exceptions import Retry
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import NullPool

import celery_app
from app.config import settings
from app.services import store_reports
from app.services.landing_funnel import date_range
from app.tasks import store_downloads as jobs

NOW = datetime(2026, 12, 28, 19, 1, tzinfo=timezone.utc)
FIRST, TODAY = date_range(90, NOW)


@pytest.fixture(autouse=True)
def fixed_calendar(monkeypatch):
    monkeypatch.setattr(jobs, "date_range", lambda days: date_range(days, NOW))


def test_two_independent_beat_jobs_with_finite_runtime():
    task = jobs.sync_store_downloads
    assert 0 < task.soft_time_limit < task.time_limit < 3600
    assert task.max_retries == 2
    for platform in ("ios", "android"):
        entry = celery_app.app.conf.beat_schedule["sync-store-downloads-" + platform]
        assert entry["task"] == task.name and entry["args"] == (platform,)
        assert entry["schedule"].hour == {0, 6, 12, 18}
        assert entry["options"]["expires"] < 6 * 3600


@pytest.mark.parametrize("value", [
    {TODAY: None}, {TODAY: -1}, {TODAY: "7"}, {TODAY: True}, {TODAY: 2.0},
    {TODAY: 10_000_001}, {TODAY + timedelta(days=1): 4}, {FIRST - timedelta(days=1): 4},
])
def test_invalid_report_never_replaces_good_rows(monkeypatch, value):
    fetch = Mock(return_value=store_reports.StoreResult(value, {TODAY: 1}, "ok"))
    monkeypatch.setattr(store_reports, "fetch_store", fetch)
    report = jobs._pull("ios")
    assert report.status == "error" and report.reason == "invalid_report"
    assert report.overall == report.landing == {}


@pytest.mark.parametrize("result, expected", [
    (store_reports.StoreResult({}, {}, "ok"), ("pending", "pending")),
    (store_reports.StoreResult({}, {}, "unconfigured", "missing_credentials"), ("unconfigured", "missing_credentials")),
    (store_reports.StoreResult({TODAY: 13}, {}, "error", "access"), ("error", "access")),
    (store_reports.StoreResult({}, {}, "error", "unsafe detail"), ("error", "invalid_report")),
])
def test_no_rows_when_waiting_or_failed(monkeypatch, result, expected):
    monkeypatch.setattr(store_reports, "fetch_store", Mock(return_value=result))
    report = jobs._pull("ios")
    assert (report.status, report.reason) == expected
    assert report.overall == report.landing == {}


def test_retry_only_transient_errors_without_raw_exception(monkeypatch):
    task = jobs.sync_store_downloads
    retry = Mock(side_effect=Retry())
    monkeypatch.setattr(task, "retry", retry)
    monkeypatch.setattr(jobs, "_run", AsyncMock(side_effect=[RuntimeError("secret"), ("error", "access")]))
    with pytest.raises(Retry):
        task.run("ios")
    retry.assert_called_once_with(countdown=60)
    assert task.run("android") == {"status": "error", "reason": "access"}
    assert task.run("unknown") == {"status": "error", "reason": "invalid_report"}


async def test_postgres_lock_skips_only_the_running_store_then_releases(monkeypatch):
    url = os.getenv("LANDING_PG_TEST_URL") or os.getenv("DATABASE_URL")
    if not url or url == "postgresql+asyncpg://test:test@localhost/test":
        pytest.skip("requires PostgreSQL")
    monkeypatch.setattr(settings, "DATABASE_URL", url)
    fetch = Mock(return_value=store_reports.StoreResult({TODAY: 55}, {}, "ok"))
    monkeypatch.setattr(store_reports, "fetch_store", fetch)
    save = AsyncMock()
    monkeypatch.setattr(jobs, "_save", save)  # Never write to persistent tables.
    engine = create_async_engine(url, poolclass=NullPool)
    try:
        async with engine.connect() as conn:
            assert await conn.scalar(select(func.pg_try_advisory_lock(jobs._LOCK_NAMESPACE, 1)))
            assert await jobs._run("ios") == ("busy", None)
            fetch.assert_not_called()
            assert await jobs._run("android") == ("ok", None)
        assert await jobs._run("ios") == ("ok", None)
        assert await jobs._run("ios") == ("ok", None)
        assert [call.args[0] for call in fetch.call_args_list] == ["android", "ios", "ios"]
        assert save.await_count == 3
    finally:
        await engine.dispose()
