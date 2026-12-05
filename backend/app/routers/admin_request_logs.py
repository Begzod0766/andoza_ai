"""Admin «So'rovlar jurnali» (spec 2026-12-05-sorovlar-jurnali-design).

GET /admin/request-logs          filtered, paged rows, newest first
GET /admin/request-logs/summary  totals and per-route numbers for the last N hours

Paging uses limit+1 (``has_more``), not COUNT(*): the table holds millions of rows.
"""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from typing import Literal
from urllib.parse import quote

from fastapi import APIRouter, Query
from pydantic import BaseModel
from sqlalchemy import and_, func, select

from app.api.v1.deps import AdminUser, DbSession
from app.config import settings
from app.models.request_log import RequestLog

router = APIRouter(prefix="/admin/request-logs", tags=["admin-request-logs"])

StatusClass = Literal["2xx", "3xx", "4xx", "5xx"]
Method = Literal["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"]


class RequestLogOut(BaseModel):
    id: int
    created_at: datetime
    method: str
    route: str
    status: int
    duration_ms: int
    user_id: uuid.UUID | None
    request_id: str
    response_bytes: int | None
    platform: str
    client: str | None
    app_version: str | None
    ip_hash: str | None
    error_type: str | None
    error_message: str | None
    sentry_url: str | None = None


class RequestLogPage(BaseModel):
    items: list[RequestLogOut]
    page: int
    per_page: int
    has_more: bool


class RouteStats(BaseModel):
    route: str
    method: str
    count: int
    errors_4xx: int
    errors_5xx: int
    error_rate: float  # % of requests that ended 5xx
    p50_ms: int
    p95_ms: int


class RequestLogSummary(BaseModel):
    since: datetime
    total: int
    errors_4xx: int
    errors_5xx: int
    p50_ms: int
    p95_ms: int
    routes: list[RouteStats]


def _sentry_url(row: RequestLog) -> str | None:
    base = settings.SENTRY_ISSUES_URL
    if not base or row.status < 500:
        return None
    return f"{base.rstrip('/')}/?query={quote(f'request_id:{row.request_id}')}"


def _out(row: RequestLog) -> RequestLogOut:
    out = RequestLogOut.model_validate(row, from_attributes=True)
    out.sentry_url = _sentry_url(row)
    return out


_CLASS_RANGES = {"2xx": (200, 300), "3xx": (300, 400), "4xx": (400, 500), "5xx": (500, 600)}


@router.get("", response_model=RequestLogPage, summary="Request log rows, newest first")
async def list_request_logs(
    admin: AdminUser,
    db: DbSession,
    since: datetime | None = None,
    until: datetime | None = None,
    status: int | None = Query(None, ge=100, le=599),
    status_class: StatusClass | None = None,
    route: str | None = Query(None, max_length=200),
    method: Method | None = None,
    user_id: uuid.UUID | None = None,
    errors_only: bool = False,
    min_ms: int | None = Query(None, ge=0),
    page: int = Query(1, ge=1, le=10_000),
    per_page: int = Query(50, ge=1, le=200),
) -> RequestLogPage:
    conds = []
    if since is not None:
        conds.append(RequestLog.created_at >= since)
    if until is not None:
        conds.append(RequestLog.created_at < until)
    if status is not None:
        conds.append(RequestLog.status == status)
    if status_class is not None:
        lo, hi = _CLASS_RANGES[status_class]
        conds.append(and_(RequestLog.status >= lo, RequestLog.status < hi))
    if route:
        conds.append(RequestLog.route == route)
    if method is not None:
        conds.append(RequestLog.method == method)
    if user_id is not None:
        conds.append(RequestLog.user_id == user_id)
    if errors_only:
        conds.append(RequestLog.status >= 400)
    if min_ms is not None:
        conds.append(RequestLog.duration_ms >= min_ms)

    query = (
        select(RequestLog)
        .where(*conds)
        .order_by(RequestLog.created_at.desc(), RequestLog.id.desc())
        .offset((page - 1) * per_page)
        .limit(per_page + 1)
    )
    rows = list((await db.execute(query)).scalars().all())
    return RequestLogPage(
        items=[_out(r) for r in rows[:per_page]],
        page=page,
        per_page=per_page,
        has_more=len(rows) > per_page,
    )


@router.get("/summary", response_model=RequestLogSummary, summary="Totals and per-route numbers for the last N hours")
async def request_log_summary(
    admin: AdminUser,
    db: DbSession,
    hours: int = Query(24, ge=1, le=24 * 30),
) -> RequestLogSummary:
    since = datetime.now(timezone.utc) - timedelta(hours=hours)
    in_window = RequestLog.created_at >= since
    is_5xx = RequestLog.status >= 500
    is_4xx = and_(RequestLog.status >= 400, RequestLog.status < 500)
    p50 = func.percentile_cont(0.5).within_group(RequestLog.duration_ms)
    p95 = func.percentile_cont(0.95).within_group(RequestLog.duration_ms)

    totals = (await db.execute(
        select(
            func.count(),
            func.count().filter(is_4xx),
            func.count().filter(is_5xx),
            p50,
            p95,
        ).where(in_window)
    )).one()

    count = func.count().label("count")
    route_rows = (await db.execute(
        select(
            RequestLog.route,
            RequestLog.method,
            count,
            func.count().filter(is_4xx),
            func.count().filter(is_5xx),
            p50,
            p95,
        )
        .where(in_window)
        .group_by(RequestLog.route, RequestLog.method)
        .order_by(count.desc())
        .limit(200)
    )).all()

    return RequestLogSummary(
        since=since,
        total=totals[0] or 0,
        errors_4xx=totals[1] or 0,
        errors_5xx=totals[2] or 0,
        p50_ms=round(totals[3] or 0),
        p95_ms=round(totals[4] or 0),
        routes=[
            RouteStats(
                route=r[0],
                method=r[1],
                count=r[2],
                errors_4xx=r[3],
                errors_5xx=r[4],
                error_rate=round(100 * r[4] / r[2], 1) if r[2] else 0.0,
                p50_ms=round(r[5] or 0),
                p95_ms=round(r[6] or 0),
            )
            for r in route_rows
        ],
    )
