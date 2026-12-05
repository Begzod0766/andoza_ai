"""Request log against a real Postgres: the batch insert, the admin queries
(percentile_cont, FILTER) and the retention delete run their real SQL.

Needs a migrated database (CI's DATABASE_URL, or GUEST_PG_TEST_URL locally);
skips without one. Rows are tagged with a unique route and removed afterwards.
"""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import delete, func, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.core import request_log
from app.models.request_log import RequestLog
from app.routers.admin_request_logs import list_request_logs, request_log_summary
from app.tasks import maintenance
from tests.test_guest_pg import _url

pytestmark = pytest.mark.skipif(_url() is None, reason="no Postgres (set GUEST_PG_TEST_URL or DATABASE_URL)")


@pytest.fixture
async def Session():
    engine = create_async_engine(_url(), poolclass=NullPool)
    try:
        async with engine.connect() as conn:
            exists = (await conn.execute(text("SELECT to_regclass('request_logs')"))).scalar()
    except Exception as exc:  # noqa: BLE001
        await engine.dispose()
        pytest.skip(f"Postgres not reachable: {type(exc).__name__}")
    if not exists:
        await engine.dispose()
        pytest.skip("request_logs not migrated")
    factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    yield factory
    await engine.dispose()


@pytest.fixture
def tag():
    return f"/api/test/{uuid.uuid4().hex}"


@pytest.fixture(autouse=True)
async def cleanup(Session, tag):
    request_log.drain(10**6)
    yield
    async with Session() as db:
        await db.execute(delete(RequestLog).where(RequestLog.route.like(f"{tag}%")))
        await db.commit()


def _row(route, *, status=200, ms=10, at=None, user_id=None):
    return {
        "created_at": at or datetime.now(timezone.utc), "method": "GET", "route": route, "status": status,
        "duration_ms": ms, "user_id": user_id, "request_id": uuid.uuid4().hex, "response_bytes": 5,
        "platform": "web", "client": "Chrome·macOS", "app_version": None, "ip_hash": None,
        "error_type": None, "error_message": None,
    }


async def test_flush_insert_list_and_summary(Session, tag):
    uid = uuid.uuid4()
    for i in range(10):
        request_log.record(_row(tag, ms=(i + 1) * 100, status=500 if i == 9 else 200, user_id=uid if i < 3 else None))
    request_log.record(_row(f"{tag}/b", status=404))
    assert await request_log.flush(session_factory=Session) == 11

    async with Session() as db:
        page = await list_request_logs(
            admin=None, db=db, since=None, until=None, status=None, status_class="5xx", route=tag, method=None,
            user_id=None, errors_only=False, min_ms=None, page=1, per_page=50,
        )
        assert [i.status for i in page.items] == [500]
        page = await list_request_logs(
            admin=None, db=db, since=None, until=None, status=None, status_class=None, route=tag, method="GET",
            user_id=uid, errors_only=False, min_ms=200, page=1, per_page=1,
        )
        assert len(page.items) == 1 and page.has_more is True

        summary = await request_log_summary(admin=None, db=db, hours=1)
    mine = {r.route: r for r in summary.routes if r.route.startswith(tag)}
    a = mine[tag]
    assert (a.count, a.errors_5xx, a.error_rate) == (10, 1, 10.0)
    assert a.p50_ms == 550 and a.p95_ms == 955
    assert mine[f"{tag}/b"].errors_4xx == 1
    assert summary.total >= 11


async def test_cleanup_deletes_only_rows_past_retention(Session, tag, monkeypatch):
    now = datetime.now(timezone.utc)
    monkeypatch.setattr(maintenance, "_LOG_BATCH", 2)
    for days in (1, 13, 15, 20, 30):
        request_log.record(_row(tag, at=now - timedelta(days=days)))
    await request_log.flush(session_factory=Session)

    out = await maintenance.cleanup_request_logs_async(now=now, session_factory=Session)
    assert out["deleted"] >= 3
    async with Session() as db:
        left = (await db.execute(select(func.count()).where(RequestLog.route == tag))).scalar()
    assert left == 2
