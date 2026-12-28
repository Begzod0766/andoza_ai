"""Studio user events and anonymous landing conversions.

POST /events                      batch of named, PII-free events (guest or signed in)
POST /events/landing              single anonymous landing event
GET  /admin/user-events/summary   per-name counts for the last N hours
GET  /admin/user-events/landing   distinct browsers by landing day
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

import structlog
from fastapi import APIRouter, HTTPException, Query, Request, status
from pydantic import UUID4, BaseModel, ConfigDict, Field, StrictBool
from sqlalchemy import and_, func, select

from app.api.v1.deps import AdminUser, DbSession
from app.config import settings
from app.core import request_log, user_events
from app.core.cache import get_redis
from app.models.user_event import UserEvent
from app.routers.auth import _enforce_rate_limit, _get_client_ip
from app.services import landing_funnel

logger = structlog.get_logger(__name__)

router = APIRouter(prefix="/events", tags=["events"])
admin_router = APIRouter(prefix="/admin/user-events", tags=["admin-user-events"])

_LIMIT, _WINDOW = 120, 60  # requests per IP per minute (a batch is one request)
_TOO_MANY = "Juda ko'p so'rov yuborildi."


class EventIn(BaseModel):
    name: str = Field(max_length=40)
    props: dict | None = None


class EventsIn(BaseModel):
    session_id: str = Field(pattern=user_events.SESSION_RE)
    events: list[EventIn] = Field(min_length=1, max_length=user_events.MAX_BATCH)


class EventsAccepted(BaseModel):
    accepted: int


async def _can_record(request: Request) -> bool:
    if not settings.USER_EVENTS_ENABLED:
        return False
    # Do Not Track / Global Privacy Control: honour it on the server too.
    if request.headers.get("dnt") == "1" or request.headers.get("sec-gpc") == "1":
        return False
    try:
        await _enforce_rate_limit(get_redis(), f"events_ip:{_get_client_ip(request)}", _LIMIT, _WINDOW, _TOO_MANY)
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001 — Redis down must not stop tracking
        logger.warning("user_events_rate_limit_unavailable", error=type(exc).__name__)
    return True


@router.post("", response_model=EventsAccepted, status_code=status.HTTP_202_ACCEPTED,
             summary="Record a batch of Studio events (fail-open, PII-free)")
async def post_events(body: EventsIn, request: Request) -> EventsAccepted:
    if not await _can_record(request):
        return EventsAccepted(accepted=0)

    user_id = request_log._user_id(request.scope, request.scope.get("headers") or [])
    now = datetime.now(timezone.utc)
    accepted = 0
    for event in body.events:
        if event.name not in user_events.EVENT_NAMES:
            continue
        user_events.record({
            "created_at": now,
            "user_id": user_id,
            "session_id": body.session_id,
            "name": event.name,
            "platform": "web",
            "props": user_events.clean_props(event.props),
        })
        accepted += 1
    return EventsAccepted(accepted=accepted)


class LandingEventIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    browser_id: UUID4
    visit_id: UUID4
    event: landing_funnel.Action
    test: StrictBool = False


@router.post("/landing", status_code=status.HTTP_202_ACCEPTED, summary="Record an anonymous landing event")
async def post_landing_event(body: LandingEventIn, request: Request) -> EventsAccepted:
    if not await _can_record(request):
        return EventsAccepted(accepted=0)
    landing_funnel.record(body.event, browser_id=body.browser_id, visit_id=body.visit_id, test=body.test)
    return EventsAccepted(accepted=1)


@admin_router.get("/landing", summary="Landing conversions by Tashkent calendar day")
async def landing_conversions(
    admin: AdminUser,
    db: DbSession,
    days: landing_funnel.WindowDays = Query("7"),
    test: bool = Query(False),
) -> landing_funnel.Report:
    return await landing_funnel.report(db, days=int(days), test=test)


class EventStats(BaseModel):
    name: str
    count: int
    users: int
    sessions: int


class UserEventsSummary(BaseModel):
    since: datetime
    total: int
    users: int
    sessions: int
    events: list[EventStats]


@admin_router.get("/summary", response_model=UserEventsSummary, summary="Event counts per name for the last N hours")
async def user_events_summary(
    admin: AdminUser,
    db: DbSession,
    hours: int = Query(24, ge=1, le=24 * 90),
) -> UserEventsSummary:
    since = datetime.now(timezone.utc) - timedelta(hours=hours)
    # Keep the Studio summary independent of landing traffic, including QA.
    in_window = and_(UserEvent.created_at >= since, UserEvent.name.in_(user_events.EVENT_NAMES))
    totals = (await db.execute(
        select(func.count(), func.count(func.distinct(UserEvent.user_id)), func.count(func.distinct(UserEvent.session_id)))
        .where(in_window)
    )).one()
    count = func.count().label("count")
    rows = (await db.execute(
        select(
            UserEvent.name,
            count,
            func.count(func.distinct(UserEvent.user_id)),
            func.count(func.distinct(UserEvent.session_id)),
        )
        .where(in_window)
        .group_by(UserEvent.name)
        .order_by(count.desc())
        .limit(50)
    )).all()
    return UserEventsSummary(
        since=since,
        total=totals[0] or 0,
        users=totals[1] or 0,
        sessions=totals[2] or 0,
        events=[EventStats(name=r[0], count=r[1], users=r[2], sessions=r[3]) for r in rows],
    )
