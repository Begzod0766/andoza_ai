"""Studio user events (spec 2026-12-09-studio-user-events-design).

POST /events hands validated rows to an in-memory queue; a background task per
worker writes them to ``user_events`` in one multi-row INSERT every 2 s (or at
500 rows). Fail-open like the request log: tracking never breaks or slows the
Studio, and a failed batch is dropped, not retried.

What is kept: a whitelisted event name, a random per-tab session id, the user
id when a valid token came along, and props reduced to whitelisted keys whose
values are numbers, booleans or short slugs. Never kept: free text, names,
phone, email, URLs/query strings, IP.
"""
from __future__ import annotations

import asyncio
import re
from collections import deque
from typing import Any

import structlog

from app.config import settings

logger = structlog.get_logger(__name__)

EVENT_NAMES = frozenset({
    "studio_opened",
    "room_edit_saved",
    "item_placed",
    "item_removed",
    "estimate_opened",
    "render_started",
    "ai_build_started",
})

# Only these keys survive; each is a number/bool/slug by contract.
PROP_KEYS = frozenset({
    "kind",      # item kind / category slug: "sofa", "door"
    "source",    # where it came from: "catalog", "ai", "upload"
    "room_type", # "bedroom"
    "mode",      # "2d", "3d"
    "count",     # how many
    "items",     # items in the room
    "walls",
    "openings",
})
MAX_PROPS = 6
MAX_BATCH = 20
MAX_INT = 100_000
SLUG_RE = re.compile(r"^[a-z0-9_.-]{1,40}$")
SESSION_RE = r"^[A-Za-z0-9-]{8,64}$"

_QUEUE_MAX = 10_000
_BATCH = 500
_FLUSH_EVERY_S = 2.0

_queue: deque[dict[str, Any]] = deque(maxlen=_QUEUE_MAX)
_wake: asyncio.Event | None = None
_task: asyncio.Task | None = None


def _clean_value(value: Any) -> Any:
    if isinstance(value, bool):
        return value
    if isinstance(value, int):
        return value if 0 <= value <= MAX_INT else None
    if isinstance(value, str) and SLUG_RE.match(value) and "@" not in value:
        # a run of 6+ digits could be a phone number
        return None if re.search(r"\d{6,}", value) else value
    return None


def clean_props(props: Any) -> dict[str, Any]:
    """Keep whitelisted keys with number/bool/slug values, at most MAX_PROPS."""
    if not isinstance(props, dict):
        return {}
    out: dict[str, Any] = {}
    for key, value in props.items():
        if key not in PROP_KEYS or len(out) >= MAX_PROPS:
            continue
        cleaned = _clean_value(value)
        if cleaned is not None:
            out[key] = cleaned
    return out


def record(row: dict[str, Any]) -> None:
    _queue.append(row)  # full → the oldest is dropped (deque maxlen)
    if _wake is not None and len(_queue) >= _BATCH:
        _wake.set()


def drain(limit: int = _BATCH) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    while _queue and len(rows) < limit:
        rows.append(_queue.popleft())
    return rows


def pending() -> int:
    return len(_queue)


async def flush(session_factory=None) -> int:
    """Write what is queued, a batch at a time; a failed batch is dropped."""
    from sqlalchemy import insert

    from app.models.user_event import UserEvent

    if session_factory is None:
        from app.database import AsyncSessionLocal as session_factory  # noqa: N813

    written = 0
    while rows := drain():
        try:
            async with session_factory() as db:
                await db.execute(insert(UserEvent), rows)
                await db.commit()
            written += len(rows)
        except Exception as exc:  # noqa: BLE001
            logger.warning("user_events_flush_failed", rows=len(rows), error=type(exc).__name__)
    return written


async def _loop() -> None:
    assert _wake is not None
    while True:
        try:
            await asyncio.wait_for(_wake.wait(), timeout=_FLUSH_EVERY_S)
        except asyncio.TimeoutError:
            pass
        _wake.clear()
        await flush()


def start_writer() -> None:
    global _wake, _task
    if _task is not None and not _task.done():
        return
    _wake = asyncio.Event()
    _task = asyncio.get_running_loop().create_task(_loop(), name="user-events-writer")


async def stop_writer() -> None:
    global _task, _wake
    if _task is not None:
        _task.cancel()
        try:
            await _task
        except (asyncio.CancelledError, Exception):  # noqa: BLE001
            pass
    _task, _wake = None, None
    await flush()
