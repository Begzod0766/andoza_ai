"""Anonymous landing visits and conversions in the existing user_events queue.

Both identifiers are random UUIDs. Only their scoped digests are kept, for
the same period as Studio events. No account, URL or client timestamp is used.
"""
from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone
from hashlib import sha256
from typing import Literal, get_args
from uuid import UUID
from zoneinfo import ZoneInfo

from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.core import user_events
from app.models.user_event import UserEvent

Action = Literal["visit", "draw_open", "draw_start", "ios_click", "android_click"]
WindowDays = Literal["1", "7", "30", "90"]
_TZ = ZoneInfo("Asia/Tashkent")
_WINDOW = timedelta(minutes=30)
# A click beacon can reach the API just ahead of an in-flight visit request.
_EARLY = timedelta(seconds=10)


class Counts(BaseModel):
    visitors: int = 0
    draw_open: int = 0
    draw_start: int = 0
    store: int = 0
    ios: int = 0
    android: int = 0


class DailyCounts(Counts):
    date: date


class Report(Counts):
    enabled: bool
    days: int
    since: date
    until: date
    daily: list[DailyCounts]


def _name(action: Action, test: bool) -> str:
    return ("lp_qa_" if test else "lp_") + action


def record(action: Action, *, browser_id: UUID, visit_id: UUID, test: bool) -> None:
    user_events.record({
        "created_at": datetime.now(timezone.utc),
        "user_id": None,
        "session_id": sha256(b"landing-visit:" + visit_id.bytes).hexdigest(),
        "name": _name(action, test),
        "platform": "web",
        "props": {"browser_id": sha256(b"landing-browser:" + browser_id.bytes).hexdigest()},
    })


def _query(start: datetime, now: datetime, test: bool):
    names = {action: _name(action, test) for action in get_args(Action)}
    browser = UserEvent.props["browser_id"].astext
    # Anchor all actions to the first paired visit. Duplicate visits cannot
    # extend the timer, and the order in which workers flush rows is irrelevant.
    landed = func.min(UserEvent.created_at).filter(UserEvent.name == names["visit"]).over(
        partition_by=(UserEvent.session_id, browser),
    )
    cutoff = now - timedelta(days=settings.USER_EVENTS_RETENTION_DAYS)
    events = (
        select(browser.label("browser"), UserEvent.created_at, UserEvent.name, landed.label("landed"))
        .where(
            UserEvent.name.in_(names.values()),
            UserEvent.created_at.between(max(cutoff, start - _WINDOW), now),
        )
        .subquery()
    )
    e = events.c
    day = func.date(func.timezone(_TZ.key, e.landed))
    distinct_browsers = func.count(e.browser.distinct())
    ios = e.name == names["ios_click"]
    android = e.name == names["android_click"]
    # The rollup row counts distinct browsers across the entire period,
    # including people who return on multiple days or click both stores.
    return (
        select(
            day.label("date"),
            distinct_browsers.label("visitors"),
            distinct_browsers.filter(e.name == names["draw_open"]).label("draw_open"),
            distinct_browsers.filter(e.name == names["draw_start"]).label("draw_start"),
            distinct_browsers.filter(ios | android).label("store"),
            distinct_browsers.filter(ios).label("ios"),
            distinct_browsers.filter(android).label("android"),
        )
        .where(
            e.landed >= start,
            e.created_at.between(e.landed - _EARLY, e.landed + _WINDOW),
        )
        .group_by(func.rollup(day))
    )


def date_range(days: int, now: datetime | None = None) -> tuple[date, date]:
    """Inclusive Tashkent calendar days shared by the web and store reports."""
    until = (now or datetime.now(timezone.utc)).astimezone(_TZ).date()
    return until - timedelta(days=days - 1), until


async def report(db: AsyncSession, *, days: int, test: bool, now: datetime | None = None) -> Report:
    now = now or datetime.now(timezone.utc)
    since, until = date_range(days, now)
    start = datetime.combine(since, time.min, tzinfo=_TZ)
    rows = await db.execute(_query(start, now, test))
    counts = {row["date"]: row for row in rows.mappings()}
    dates = (since + timedelta(days=i) for i in range(days))
    return Report(
        enabled=settings.USER_EVENTS_ENABLED,
        days=days,
        since=since,
        until=until,
        daily=[DailyCounts(**counts.get(day, {"date": day})) for day in dates],
        **counts.get(None, {}),
    )
