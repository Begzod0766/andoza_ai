"""Reserve one daily render while the API and media worker share a job.

The existing daily counter holds completed pictures. Pending jobs occupy
slots too, but expire if a process dies. Redis WATCH makes admission and
settlement atomic across API processes and workers, including at midnight.
"""
from __future__ import annotations

import logging
import time
import uuid
from dataclasses import dataclass

from celery.exceptions import Ignore

from app.core.cache import get_redis
from app.services.llm import BudgetExceededError, _budget_key

logger = logging.getLogger(__name__)

# Covers the provider's timeouts, image transfer and processing. Reset on
# pickup so time spent waiting in the queue doesn't shorten a running job.
HOLD_SECONDS = 30 * 60
COUNTER_HEADER = "render_counter"


class RenderPending(Exception):
    """The last available slot is still in use and can become available again."""


@dataclass(frozen=True)
class RenderSlot:
    counter: str
    job_id: str

    @property
    def pending(self) -> str:
        return self.counter + ":pending"

    @property
    def running(self) -> str:
        return "running:" + self.job_id

    async def cancel(self) -> bool:
        """Only the publisher can release an unclaimed job."""
        return bool(await get_redis().zrem(self.pending, self.job_id))

    async def claim(self) -> bool:
        """A cancelled, stale or duplicate message must not call the provider."""
        async def take(pipe):
            deadline = await pipe.zscore(self.pending, self.job_id)
            now = time.time()
            if deadline is None or deadline <= now:
                return False
            pipe.multi()
            pipe.zrem(self.pending, self.job_id)
            pipe.zadd(self.pending, {self.running: now + HOLD_SECONDS})
            pipe.expire(self.pending, HOLD_SECONDS + 1)
            return True

        return await get_redis().transaction(take, self.pending, value_from_callable=True)

    async def finish(self, success: bool) -> None:
        """Convert this job's hold into one use, or just release it on failure."""
        async def settle(pipe):
            if await pipe.zscore(self.pending, self.running) is None:
                return
            pipe.multi()
            pipe.zrem(self.pending, self.running)
            if success:
                pipe.incr(self.counter)
                pipe.expire(self.counter, 86400)

        await get_redis().transaction(settle, self.pending)


async def reserve_render(user_id: str, limit: int) -> RenderSlot:
    slot = RenderSlot(_budget_key(user_id, "render"), str(uuid.uuid4()))

    async def reserve(pipe):
        now = time.time()
        used = int(await pipe.get(slot.counter) or 0)
        held = await pipe.zcount(slot.pending, f"({now}", "+inf")
        if used >= limit:
            raise BudgetExceededError()
        if used + held >= limit:
            raise RenderPending()
        pipe.multi()
        pipe.zremrangebyscore(slot.pending, "-inf", now)
        pipe.zadd(slot.pending, {slot.job_id: now + HOLD_SECONDS})
        pipe.expire(slot.pending, HOLD_SECONDS + 1)

    await get_redis().transaction(reserve, slot.counter, slot.pending)
    return slot


async def run_render(request, operation, *args) -> dict:
    """Run one paid job. The task result can be a failure even on Celery SUCCESS."""
    counter = (request.headers or {}).get(COUNTER_HEADER)
    if not counter:
        # A job published before this change was already charged at submission.
        return await operation(*args)
    slot = RenderSlot(counter, request.id)
    if not await slot.claim():
        # Leave a previous delivery's result intact.
        raise Ignore()
    success = False
    try:
        result = await operation(*args)
        success = result.get("status") == "ok"
        return result
    finally:
        try:
            await slot.finish(success)
        except Exception:
            # Never lose a finished image or repeat paid work over bookkeeping.
            logger.exception("render allowance settlement failed job=%s", request.id)
