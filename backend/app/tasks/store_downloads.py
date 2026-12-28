"""One independent, bounded worker task per store. No provider payloads in logs."""
from __future__ import annotations

import asyncio
from datetime import date, datetime, timezone
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncConnection, create_async_engine
from sqlalchemy.pool import NullPool

from app.config import settings
from app.models.landing_download import PLATFORMS, LandingDownload, StoreDownload, StoreSync, SyncReason, SyncStatus
from app.services import store_reports
from app.services.landing_funnel import date_range
from celery_app import app

_LOCK_NAMESPACE = 0x53544F52  # STOR, plus a separate key per platform
_Count = Annotated[int, Field(ge=0, le=10_000_000)]


class _Snapshot(BaseModel):
    """Validate the provider result before any insert, including status codes."""
    model_config = ConfigDict(strict=True, from_attributes=True)
    status: SyncStatus
    reason: SyncReason | None = None
    overall: dict[date, _Count] = Field(default_factory=dict, max_length=90)
    landing: dict[date, _Count] = Field(default_factory=dict, max_length=90)


def _pull(platform: str) -> _Snapshot:
    since, until = date_range(90)
    try:
        result = store_reports.fetch_store(platform, since, until)
    except Exception:
        # Exceptions from a provider may contain signed URLs, tokens or reports.
        return _Snapshot(status="error", reason="unavailable")
    try:
        report = _Snapshot.model_validate(result)
    except ValidationError:
        return _Snapshot(status="error", reason="invalid_report")
    if report.status not in ("ok", "partial"):
        return _Snapshot(status=report.status, reason=report.reason)
    if any(not since <= day <= until for day in report.overall.keys() | report.landing.keys()):
        return _Snapshot(status="error", reason="invalid_report")
    if not report.overall and not report.landing and report.status == "ok":
        return _Snapshot(status="pending", reason="pending")
    return report


async def _save(conn: AsyncConnection, platform: str, report: _Snapshot) -> None:
    # Never fill gaps or delete a missing day. Only an explicit provider value
    # (including 0) supersedes manual data for that day and platform.
    for model, values in ((StoreDownload, report.overall), (LandingDownload, report.landing)):
        if not values:
            continue
        flags = {"imported": True} if model is LandingDownload else {"from_console": False}
        stmt = insert(model).values([
            {"date": day, "platform": platform, "downloads": total, **flags}
            for day, total in sorted(values.items())
        ])
        await conn.execute(stmt.on_conflict_do_update(
            index_elements=[model.date, model.platform],
            set_={"downloads": stmt.excluded.downloads, **flags},
        ))
    now = datetime.now(timezone.utc)
    state = {"checked_at": now, "status": report.status, "reason": report.reason}
    if report.overall or report.landing:
        state["synced_at"] = now
    # Preserve the last successful sync time when a check yields no report.
    stmt = insert(StoreSync).values(platform=platform, **state)
    await conn.execute(stmt.on_conflict_do_update(index_elements=[StoreSync.platform], set_=state))


async def _run(platform: str) -> tuple[str, str | None]:
    # A dedicated session lock survives the commit before network I/O. NullPool
    # closes the physical session and releases its lock on any exit, even a crash.
    engine = create_async_engine(
        settings.DATABASE_URL, poolclass=NullPool, connect_args={"timeout": 10, "command_timeout": 30},
    )
    try:
        async with engine.connect() as conn:
            key = PLATFORMS.index(platform) + 1
            if not await conn.scalar(select(func.pg_try_advisory_lock(_LOCK_NAMESPACE, key))):
                return "busy", None
            await conn.commit()
            # This process runs just one Celery task. Keep the synchronous
            # fetch on its main thread so Celery's soft limit can interrupt it.
            report = _pull(platform)
            async with conn.begin():
                await _save(conn, platform, report)
            return report.status, report.reason
    finally:
        await engine.dispose()


@app.task(
    name="app.tasks.store_downloads.sync_store_downloads", bind=True, ignore_result=True,
    max_retries=2, soft_time_limit=300, time_limit=330,
)
def sync_store_downloads(self, platform: str) -> dict:
    if platform not in PLATFORMS:
        return {"status": "error", "reason": "invalid_report"}
    try:
        status, reason = asyncio.run(_run(platform))
    except Exception:
        status, reason = "error", "unavailable"
    if reason == "unavailable" and self.request.retries < self.max_retries:
        raise self.retry(countdown=60 * (2 ** self.request.retries))
    return {"status": status, "reason": reason}


def enqueue_both() -> bool:
    """Always attempt both publications, without waiting for broker retries."""
    queued = True
    for platform in PLATFORMS:
        try:
            sync_store_downloads.apply_async(args=(platform,), expires=3600, retry=False)
        except Exception:
            queued = False
    return queued
