"""Admin-entered store reports for the official andoza_landing campaign only.

Zero is a reported value. An absent date/platform means no report is available.
These figures are independent of anonymous web clicks.
"""
from __future__ import annotations

from datetime import date as CalendarDate
from typing import Annotated, Literal

from fastapi import APIRouter, Query
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import delete, select, tuple_
from sqlalchemy.dialects.postgresql import insert

from app.api.v1.deps import AdminUser, DbSession
from app.models.landing_download import LandingDownload
from app.services.landing_funnel import WindowDays, date_range

router = APIRouter(prefix="/admin/user-events/landing/downloads")
DownloadCount = Annotated[int, Field(strict=True, ge=0, le=10_000_000)]


class ReportPeriod(BaseModel):
    model_config = ConfigDict(extra="forbid")
    days: WindowDays = "7"


class DownloadKey(BaseModel):
    model_config = ConfigDict(extra="forbid")
    date: CalendarDate
    platform: Literal["ios", "android"]


class DownloadRow(DownloadKey):
    downloads: DownloadCount


class DownloadReport(BaseModel):
    days: int
    since: CalendarDate
    until: CalendarDate
    rows: list[DownloadRow]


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


@router.get("", summary="Reported downloads for andoza_landing by day and platform")
async def get_downloads(
    admin: AdminUser, db: DbSession, period: Annotated[ReportPeriod, Query()],
) -> DownloadReport:
    days = int(period.days)
    since, until = date_range(days)
    result = await db.execute(
        select(LandingDownload.date, LandingDownload.platform, LandingDownload.downloads)
        .where(LandingDownload.date.between(since, until))
        .order_by(LandingDownload.date, LandingDownload.platform)
    )
    return DownloadReport(days=days, since=since, until=until, rows=result.mappings().all())


@router.put("", summary="Replace andoza_landing totals or remove individual reports with null")
async def save_downloads(body: DownloadChanges, admin: AdminUser, db: DbSession) -> dict[str, int]:
    """Update only the supplied keys in the request transaction managed by get_db."""
    rows = sorted(body.rows, key=lambda row: (row.date, row.platform))
    totals = [row.model_dump() for row in rows if row.downloads is not None]
    removals = [(row.date, row.platform) for row in rows if row.downloads is None]
    if totals:
        stmt = insert(LandingDownload).values(totals)
        await db.execute(stmt.on_conflict_do_update(
            index_elements=[LandingDownload.date, LandingDownload.platform],
            set_={"downloads": stmt.excluded.downloads},
            where=LandingDownload.downloads != stmt.excluded.downloads,
        ))
    if removals:
        keys = tuple_(LandingDownload.date, LandingDownload.platform)
        await db.execute(delete(LandingDownload).where(keys.in_(removals)))
    return {"saved": len(rows)}
