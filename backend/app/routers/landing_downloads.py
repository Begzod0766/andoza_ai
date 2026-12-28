"""Admin reporting for both app stores and the andoza_landing campaign.

Zero is a reported value. An absent date/platform means no report is available.
These figures are independent of anonymous web clicks.
"""
from __future__ import annotations

import asyncio
from datetime import date as CalendarDate
from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import delete, select, tuple_
from sqlalchemy.dialects.postgresql import insert

from app.api.v1.deps import AdminUser, DbSession
from app.core.cache import get_redis
from app.i18n.messages import localized
from app.models.landing_download import PLATFORMS, LandingDownload, StoreDownload, StoreSync, SyncReason, SyncStatus
from app.services.landing_funnel import WindowDays, date_range
from app.tasks.store_downloads import enqueue_both

router = APIRouter(prefix="/admin/user-events/landing/downloads")
DownloadCount = Annotated[int, Field(strict=True, ge=0, le=10_000_000)]
_COOLDOWN = 60


class ReportPeriod(BaseModel):
    model_config = ConfigDict(extra="forbid")
    days: WindowDays = "7"


class DownloadKey(BaseModel):
    model_config = ConfigDict(extra="forbid")
    date: CalendarDate
    platform: Literal["ios", "android"]


class DownloadRow(DownloadKey):
    downloads: DownloadCount


class OverallRow(DownloadRow):
    from_console: bool


class SyncState(BaseModel):
    platform: Literal["ios", "android"]
    status: SyncStatus
    reason: SyncReason | None
    checked_at: datetime | None
    synced_at: datetime | None


class DownloadReport(BaseModel):
    days: int
    since: CalendarDate
    until: CalendarDate
    rows: list[DownloadRow]
    overall: list[OverallRow]
    imported: list[DownloadKey]
    sync: list[SyncState]


class DownloadChange(DownloadKey):
    # Required even for removals: omitting a cell must never erase a value.
    downloads: DownloadCount | None

    @field_validator("date", mode="before")
    @classmethod
    def calendar_day(cls, value: object) -> CalendarDate:
        day = CalendarDate.fromisoformat(value) if isinstance(value, str) else None
        if day is None or day.isoformat() != value:
            raise ValueError("Expected YYYY-MM-DD")
        return day


class DownloadChanges(BaseModel):
    model_config = ConfigDict(extra="forbid")
    rows: list[DownloadChange] = Field(min_length=1, max_length=180)

    @field_validator("rows")
    @classmethod
    def unique_recent_days(cls, rows: list[DownloadChange]) -> list[DownloadChange]:
        since, until = date_range(90)
        if any(not since <= row.date <= until for row in rows):
            raise ValueError("Expected the last 90 Tashkent calendar days")
        if len({(row.date, row.platform) for row in rows}) != len(rows):
            raise ValueError("Duplicate date and platform")
        return rows


def _sync_state(platform: str, state: StoreSync | None) -> SyncState:
    # Only the worker can see credentials. Before its first check we have no
    # evidence of missing keys, and the API must not need a copy of them.
    status, reason = (state.status, state.reason) if state else ("pending", "pending")
    return SyncState(
        platform=platform, status=status, reason=reason,
        checked_at=state.checked_at if state else None, synced_at=state.synced_at if state else None,
    )


@router.get("", summary="Store-wide and andoza_landing downloads by day and platform")
async def get_downloads(
    admin: AdminUser, db: DbSession, period: Annotated[ReportPeriod, Query()],
) -> DownloadReport:
    days = int(period.days)
    since, until = date_range(days)
    campaign = (await db.execute(
        select(LandingDownload)
        .where(LandingDownload.date.between(since, until))
        .order_by(LandingDownload.date, LandingDownload.platform)
    )).scalars().all()
    overall = (await db.execute(
        select(StoreDownload).where(StoreDownload.date.between(since, until))
        .order_by(StoreDownload.date, StoreDownload.platform)
    )).scalars().all()
    states = {s.platform: s for s in (await db.execute(select(StoreSync))).scalars().all()}
    return DownloadReport(
        days=days, since=since, until=until,
        rows=[DownloadRow.model_validate(row, from_attributes=True) for row in campaign],
        overall=[OverallRow.model_validate(row, from_attributes=True) for row in overall],
        imported=[DownloadKey.model_validate(row, from_attributes=True) for row in campaign if row.imported],
        sync=[_sync_state(p, states.get(p)) for p in PLATFORMS],
    )


@router.put("", summary="Replace andoza_landing totals or remove individual reports with null")
async def save_downloads(body: DownloadChanges, admin: AdminUser, db: DbSession) -> dict[str, int]:
    """Update only the supplied keys in the request transaction managed by get_db."""
    rows = sorted(body.rows, key=lambda row: (row.date, row.platform))
    totals = [row.model_dump() for row in rows if row.downloads is not None]
    removals = [(row.date, row.platform) for row in rows if row.downloads is None]
    keys = tuple_(LandingDownload.date, LandingDownload.platform)
    # Reject the entire change set if even one target is an official import.
    # The write predicates also protect against a concurrent first import.
    protected = await db.scalar(select(LandingDownload.date).where(
        keys.in_([(row.date, row.platform) for row in rows]), LandingDownload.imported.is_(True),
    ).limit(1))
    if protected:
        raise HTTPException(409, "Avtomatik yuklangan hisobotni qo'lda o'zgartirib bo'lmaydi.")
    if totals:
        stmt = insert(LandingDownload).values(totals)
        await db.execute(stmt.on_conflict_do_update(
            index_elements=[LandingDownload.date, LandingDownload.platform],
            set_={"downloads": stmt.excluded.downloads},
            where=LandingDownload.imported.is_(False) & (LandingDownload.downloads != stmt.excluded.downloads),
        ))
    if removals:
        await db.execute(delete(LandingDownload).where(keys.in_(removals), LandingDownload.imported.is_(False)))
    return {"saved": len(rows)}


@router.post("/sync", status_code=202, response_model=dict[str, bool], summary="Queue independent store report refreshes")
async def queue_downloads(admin: AdminUser, request: Request) -> dict[str, bool] | JSONResponse:
    # The same two jobs serve all admins. Fail closed on a Redis outage.
    try:
        allowed = await asyncio.wait_for(
            get_redis().set("store_downloads:manual", "1", nx=True, ex=_COOLDOWN), timeout=3,
        )
    except Exception:
        raise HTTPException(503, "Hisobotlarni hozir yangilab bo'lmaydi.") from None
    if not allowed:
        return JSONResponse(
            {"detail": localized(request, "Biroz kuting.")}, status_code=429, headers={"Retry-After": str(_COOLDOWN)},
        )
    try:
        queued = await asyncio.wait_for(asyncio.to_thread(enqueue_both), timeout=10)
    except Exception:
        queued = False
    if not queued:
        raise HTTPException(503, "Hisobotlarni hozir yangilab bo'lmaydi.")
    return {"queued": True}
