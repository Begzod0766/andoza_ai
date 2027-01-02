"""Periodic housekeeping run by Celery beat (celery_app.beat_schedule).

cleanup_stale_guests — guest accounts (spec 2026-11-20 mehmon rejimi) that
nobody uses any more: a guest with no work (no live room, and nothing of the
/mebel workshop: project, offcut or price book) idle GUEST_CLEANUP_EMPTY_DAYS
(14), any guest idle GUEST_CLEANUP_IDLE_DAYS (100; longer than the 90-day guest
refresh token, so a guest that can still come back is never deleted). Idle =
coalesce(last_seen_at, created_at). Deleted through account_deletion, so the
storage files go too.
"""
from __future__ import annotations

import time
import uuid
from datetime import datetime, timedelta, timezone

import structlog
from sqlalchemy import Select, and_, exists, func, or_, select

from app.config import settings
from app.database import _run_after_commit_hooks
from app.models.apartment import Apartment
from app.models.furniture_project import FurnitureProject
from app.models.draft_room import DraftRoom
from app.models.user_model import UserModel
from app.models.mebel_offcut import MebelOffcut
from app.models.price_book import PriceBook
from app.models.room import Room
from app.models.user import User
from celery_app import app

logger = structlog.get_logger(__name__)

_BATCH = 200
# One run's cap: 50 batches (10 000 guests) or 10 minutes, whichever first;
# the next day's run carries on.
_MAX_BATCHES = 50
_TIME_BUDGET_S = 600


async def delete_account(db, user: User) -> None:
    # Imported on use: account_deletion pulls in the routers package, which a
    # beat process importing this module does not need.
    from app.services.account_deletion import delete_account as _delete_account

    await _delete_account(db, user)


async def _open_session():
    """An engine of this task's own (asyncio.run gives every run a new loop)."""
    from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

    engine = create_async_engine(settings.DATABASE_URL)
    return engine, async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)


def _stale_condition(now: datetime):
    idle = func.coalesce(User.last_seen_at, User.created_at)
    live_room = exists(
        select(Room.id)
        .join(Apartment, Room.apartment_id == Apartment.id)
        .where(Apartment.user_id == User.id, Room.deleted == False)  # noqa: E712
    )
    # /mebel is open to guests and needs no room: its projects, offcuts and prices go with the
    # account (ON DELETE CASCADE), so a guest who has any is not empty.
    furniture = or_(*(
        exists(select(model.user_id).where(model.user_id == User.id))
        for model in (FurnitureProject, MebelOffcut, PriceBook, DraftRoom, UserModel)
    ))
    return and_(
        User.is_guest == True,  # noqa: E712
        or_(
            and_(idle < now - timedelta(days=settings.GUEST_CLEANUP_EMPTY_DAYS), ~live_room, ~furniture),
            idle < now - timedelta(days=settings.GUEST_CLEANUP_IDLE_DAYS),
        ),
    )


def stale_guests_query(now: datetime, after_id: uuid.UUID | None = None) -> Select:
    """Ids of up to 200 guests due for deletion at *now*, in id order after
    *after_id* (keyset paging: a guest that fails to delete is passed over,
    not read again in every batch)."""
    query = select(User.id).where(_stale_condition(now))
    if after_id is not None:
        query = query.where(User.id > after_id)
    return query.order_by(User.id).limit(_BATCH)


async def cleanup_stale_guests_async(now: datetime | None = None) -> dict:
    now = now or datetime.now(timezone.utc)
    engine, Session = await _open_session()
    deleted = 0
    started = time.monotonic()
    last_id: uuid.UUID | None = None
    try:
        for _ in range(_MAX_BATCHES):
            if time.monotonic() - started > _TIME_BUDGET_S:
                break
            async with Session() as db:
                ids: list[uuid.UUID] = list(
                    (await db.execute(stale_guests_query(now, after_id=last_id))).scalars().all()
                )
            deleted += await _delete_batch(Session, ids, now)
            if len(ids) < _BATCH:
                break
            last_id = ids[-1]
    finally:
        await engine.dispose()
    logger.info("guest_cleaned", count=deleted)
    return {"deleted": deleted}


async def _delete_batch(Session, ids: list[uuid.UUID], now: datetime) -> int:
    deleted = 0
    for user_id in ids:
        # Its own transaction per guest. The row is locked and the rule
        # checked again: a guest that signed up (or came back) since the
        # list was read survives.
        async with Session() as db:
            try:
                user = (
                    await db.execute(
                        select(User)
                        .where(User.id == user_id, _stale_condition(now))
                        .with_for_update()
                    )
                ).scalar_one_or_none()
                if user is None:
                    continue
                await delete_account(db, user)
                await db.commit()
            except Exception as exc:  # one bad row must not stop the rest
                await db.rollback()
                logger.error("guest_cleanup_failed", user_id=str(user_id), error=type(exc).__name__)
                continue
            deleted += 1
            # The storage deletes delete_account queued for after the commit.
            await _run_after_commit_hooks(db)
    return deleted


@app.task(name="app.tasks.maintenance.cleanup_stale_guests")
def cleanup_stale_guests() -> dict:
    import asyncio

    return asyncio.run(cleanup_stale_guests_async())


# ---------------------------------------------------------------------------
# Request log retention (spec 2026-12-05-sorovlar-jurnali-design)
# ---------------------------------------------------------------------------

_LOG_BATCH = 10_000


def old_request_logs_delete(cutoff: datetime):
    """Delete up to 10 000 rows older than *cutoff* — short transactions, no
    long lock on a table the API writes to every 2 s."""
    from sqlalchemy import delete

    from app.models.request_log import RequestLog

    oldest = (
        select(RequestLog.id)
        .where(RequestLog.created_at < cutoff)
        .limit(_LOG_BATCH)
        .scalar_subquery()
    )
    return delete(RequestLog).where(RequestLog.id.in_(oldest))


async def cleanup_request_logs_async(now: datetime | None = None, session_factory=None) -> dict:
    now = now or datetime.now(timezone.utc)
    cutoff = now - timedelta(days=settings.REQUEST_LOG_RETENTION_DAYS)
    engine = None
    if session_factory is None:
        engine, session_factory = await _open_session()
    deleted = 0
    started = time.monotonic()
    try:
        while time.monotonic() - started < _TIME_BUDGET_S:
            async with session_factory() as db:
                result = await db.execute(old_request_logs_delete(cutoff))
                await db.commit()
            n = result.rowcount or 0
            deleted += n
            if n < _LOG_BATCH:
                break
    finally:
        if engine is not None:
            await engine.dispose()
    logger.info("request_logs_cleaned", count=deleted)
    return {"deleted": deleted}


@app.task(name="app.tasks.maintenance.cleanup_request_logs")
def cleanup_request_logs() -> dict:
    import asyncio

    return asyncio.run(cleanup_request_logs_async())


def old_user_events_delete(cutoff: datetime):
    """Delete up to 10 000 events older than *cutoff* (short transactions)."""
    from sqlalchemy import delete

    from app.models.user_event import UserEvent

    oldest = (
        select(UserEvent.id)
        .where(UserEvent.created_at < cutoff)
        .limit(_LOG_BATCH)
        .scalar_subquery()
    )
    return delete(UserEvent).where(UserEvent.id.in_(oldest))


async def cleanup_user_events_async(now: datetime | None = None, session_factory=None) -> dict:
    now = now or datetime.now(timezone.utc)
    cutoff = now - timedelta(days=settings.USER_EVENTS_RETENTION_DAYS)
    engine = None
    if session_factory is None:
        engine, session_factory = await _open_session()
    deleted = 0
    started = time.monotonic()
    try:
        while time.monotonic() - started < _TIME_BUDGET_S:
            async with session_factory() as db:
                result = await db.execute(old_user_events_delete(cutoff))
                await db.commit()
            n = result.rowcount or 0
            deleted += n
            if n < _LOG_BATCH:
                break
    finally:
        if engine is not None:
            await engine.dispose()
    logger.info("user_events_cleaned", count=deleted)
    return {"deleted": deleted}


@app.task(name="app.tasks.maintenance.cleanup_user_events")
def cleanup_user_events() -> dict:
    import asyncio

    return asyncio.run(cleanup_user_events_async())


# --- AI design inspiration pictures (spec 2026-12-18 «AI o'zi chizgan ilhom») ----------------------

_INSPIRATION_BATCH = 500


async def cleanup_ai_inspiration_async(now: datetime | None = None, session_factory=None, delete=None) -> dict:
    """Delete three-variant sets older than AI_INSPIRATION_RETENTION_DAYS, or whose room is deleted,
    with their pictures. A picture that cannot be deleted is logged; its row goes anyway."""
    from sqlalchemy import delete as sql_delete

    from app.core.storage import delete_file
    from app.models.ai_concept import AiConceptSet

    delete = delete or delete_file
    now = now or datetime.now(timezone.utc)
    cutoff = now - timedelta(days=settings.AI_INSPIRATION_RETENTION_DAYS)
    engine = None
    if session_factory is None:
        engine, session_factory = await _open_session()
    rows_deleted = files = 0
    try:
        async with session_factory() as db:
            gone_room = exists().where(Room.id == AiConceptSet.room_id, Room.deleted.is_(True))
            rows = (await db.execute(
                select(AiConceptSet.id, AiConceptSet.variants)
                .where(or_(AiConceptSet.created_at < cutoff, gone_room))
                .limit(_INSPIRATION_BATCH)
            )).all()
            for _, variants in rows:
                for v in variants or []:
                    key = v.get("image_key") if isinstance(v, dict) else None
                    if not key:
                        continue
                    try:
                        await delete(key)
                        files += 1
                    except Exception as exc:  # noqa: BLE001
                        logger.warning("ai_inspiration_file_delete_failed", key=key, error=str(exc))
            if rows:
                await db.execute(sql_delete(AiConceptSet).where(AiConceptSet.id.in_([r[0] for r in rows])))
                await db.commit()
                rows_deleted = len(rows)
    finally:
        if engine is not None:
            await engine.dispose()
    logger.info("ai_inspiration_cleaned", sets=rows_deleted, files=files)
    return {"sets": rows_deleted, "files": files}


@app.task(name="app.tasks.maintenance.cleanup_ai_inspiration")
def cleanup_ai_inspiration() -> dict:
    import asyncio

    return asyncio.run(cleanup_ai_inspiration_async())
