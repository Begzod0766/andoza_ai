"""Celery side of the AI design's three variants (app.services.ai_concept_runner does the work).

Paid and not safe to run twice, like the renders: a job whose worker died is not delivered again.
The studio's poll turns a set left running for 5 minutes into failed cards it can retry.
"""
from __future__ import annotations

import asyncio
import logging
import uuid

from celery_app import app

logger = logging.getLogger(__name__)


async def _deps():
    from sqlalchemy import select

    from app.core.storage import upload_file
    from app.models.furniture import Furniture
    from app.routers.ai import load_design_inputs
    from app.services.ai_concept_runner import Deps
    from app.services.llm import refund_budget

    async def inputs(room, prompt, room_type, db):
        return await load_design_inputs(room, prompt, room_type, db, None)

    async def furniture_prices(ids, db):
        wanted = [uuid.UUID(i) for i in ids if _is_uuid(i)]
        if not wanted:
            return {}
        rows = (await db.execute(select(Furniture.id, Furniture.price_uzs).where(Furniture.id.in_(wanted)))).all()
        return {str(fid): int(price) for fid, price in rows if price}

    return Deps(inputs=inputs, furniture_prices=furniture_prices, upload=upload_file, refund=refund_budget)


def _is_uuid(value: str) -> bool:
    try:
        uuid.UUID(str(value))
        return True
    except ValueError:
        return False


async def _with_row(set_id: str, kind: str | None) -> None:
    from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

    from app.config import settings
    from app.models.ai_concept import AiConceptSet
    from app.models.room import Room
    from app.services.ai_concept_runner import run_retry, run_set

    engine = create_async_engine(settings.DATABASE_URL)
    try:
        Session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
        async with Session() as db:
            row = await db.get(AiConceptSet, uuid.UUID(set_id))
            if row is None:
                return
            room = await db.get(Room, row.room_id)
            if room is None:
                row.status = "failed"
                await db.commit()
                return
            deps = await _deps()
            if kind is None:
                await run_set(db, row, room, deps)
            else:
                await run_retry(db, row, room, kind, deps)
    finally:
        await engine.dispose()


@app.task(
    name="app.tasks.ai_concepts.run_concept_set",
    queue="media",
    acks_late=False,
    reject_on_worker_lost=False,
)
def run_concept_set(set_id: str) -> None:
    asyncio.run(_with_row(set_id, None))


@app.task(
    name="app.tasks.ai_concepts.retry_concept_variant",
    queue="media",
    acks_late=False,
    reject_on_worker_lost=False,
)
def retry_concept_variant(set_id: str, kind: str) -> None:
    asyncio.run(_with_row(set_id, kind))
