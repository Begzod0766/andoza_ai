"""Free tests of the per-user reservation across the publisher/worker boundary."""
import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest
from celery.exceptions import Ignore

from app.core.cache import get_redis
from app.services.llm import BudgetExceededError, _budget_key
from app.services.render_allowance import COUNTER_HEADER, RenderPending, reserve_render, run_render


def _message(slot):
    return SimpleNamespace(id=slot.job_id, headers={COUNTER_HEADER: slot.counter})


async def test_concurrent_requests_cannot_overbook_or_inflate_the_counter():
    results = await asyncio.gather(*(reserve_render("u", 2) for _ in range(12)), return_exceptions=True)
    slots = [r for r in results if not isinstance(r, Exception)]
    assert len(slots) == 2
    assert sum(isinstance(r, RenderPending) for r in results) == 10
    assert await get_redis().get(slots[0].counter) is None
    assert await slots[0].cancel()
    assert not await slots[0].cancel()
    assert await reserve_render("u", 2)
    with pytest.raises(RenderPending):
        await reserve_render("u", 2)
    assert await reserve_render("someone-else", 2)


async def test_duplicate_delivery_never_runs_the_provider_twice():
    slot = await reserve_render("u", 1)
    op = AsyncMock(return_value={"status": "ok"})
    outcomes = await asyncio.gather(
        run_render(_message(slot), op), run_render(_message(slot), op), return_exceptions=True,
    )
    assert {"status": "ok"} in outcomes
    assert any(isinstance(r, Ignore) for r in outcomes)
    op.assert_awaited_once()
    await slot.finish(True)
    await slot.finish(False)
    redis = get_redis()
    assert int(await redis.get(slot.counter)) == 1
    assert 0 < await redis.ttl(slot.counter) <= 86400
    assert not await redis.exists(slot.pending)


async def test_unexpected_worker_exception_releases_only_its_own_slot():
    slot = await reserve_render("u", 2)
    other = await reserve_render("u", 2)
    assert await other.claim()
    with pytest.raises(OSError):
        await run_render(_message(slot), AsyncMock(side_effect=OSError("image unavailable")))
    assert not await other.cancel()
    await other.finish(True)
    assert await reserve_render("u", 2)
    with pytest.raises(RenderPending):
        await reserve_render("u", 2)


@pytest.mark.parametrize("running", [False, True])
async def test_lost_job_expires_without_a_second_paid_call(running):
    slot = await reserve_render("u", 1)
    if running:
        assert await slot.claim()
    await get_redis().zadd(slot.pending, {slot.running if running else slot.job_id: 1})
    replacement = await reserve_render("u", 1)
    op = AsyncMock()
    with pytest.raises(Ignore):
        await run_render(_message(slot), op)
    op.assert_not_awaited()
    await slot.finish(True)
    assert await replacement.cancel()
    assert not await get_redis().exists(slot.counter)


async def test_midnight_and_preexisting_usage():
    redis = get_redis()
    day = _budget_key("u", "render")
    await redis.set(day, 1, ex=86400)
    with pytest.raises(BudgetExceededError):
        await reserve_render("u", 1)
    slot = await reserve_render("u", 2)
    with patch("app.services.render_allowance._budget_key", return_value=day + "-next"):
        tomorrow = await reserve_render("u", 1)
        await run_render(_message(slot), AsyncMock(return_value={"status": "ok"}))
        assert int(await redis.get(day)) == 2
        assert not await redis.exists(tomorrow.counter)
        assert await tomorrow.cancel()


async def test_old_queued_jobs_remain_compatible():
    job = SimpleNamespace(id="old", headers=None)
    op = AsyncMock(return_value={"status": "ok"})
    assert await run_render(job, op, "u") == {"status": "ok"}
    op.assert_awaited_once_with("u")
