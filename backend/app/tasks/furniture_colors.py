"""Filling furniture.ai_colors from each model's thumbnail, run by Celery beat.

The AI designer chooses a sofa of the inspiration picture's colour by these (prod test 2026-12-19: the
AI drew a white sofa, the room got the orange one). From the pixels alone (product_description.
object_colors): free and the same every run, so every model without colours is read, a batch a run.
A thumbnail that cannot be read is marked [] and not tried again.
"""
from __future__ import annotations

import asyncio
from typing import Awaitable, Callable

import structlog

from app.services.product_description import object_colors
from celery_app import app

log = structlog.get_logger(__name__)

_BATCH = 300


async def fill_colors(
    *, load: Callable[[int], Awaitable[list[tuple[str, str]]]], fetch: Callable[[str], Awaitable[bytes]],
    save: Callable[[dict[str, list[str]]], Awaitable[None]], limit: int = _BATCH,
) -> int:
    """Read the colours of up to *limit* unread models; returns how many were written."""
    rows = await load(limit)
    out: dict[str, list[str]] = {}
    for furniture_id, key in rows:
        try:
            data = await fetch(key)
            out[furniture_id] = await asyncio.to_thread(object_colors, data)
        except Exception as exc:  # noqa: BLE001 — a missing or broken picture: nothing to read
            log.warning("furniture_colors.unreadable", furniture_id=furniture_id, error=str(exc))
            out[furniture_id] = []
    if out:
        await save(out)
    log.info("furniture_colors.filled", count=len(out))
    return len(out)


async def _run() -> int:
    import uuid

    from sqlalchemy import select, update
    from sqlalchemy.ext.asyncio import create_async_engine

    from app.config import settings
    from app.core.storage import download_file, storage_key_from
    from app.models.furniture import Furniture

    engine = create_async_engine(settings.DATABASE_URL)  # own process/loop

    async def load(limit: int) -> list[tuple[str, str]]:
        async with engine.connect() as conn:
            rows = (await conn.execute(
                select(Furniture.id, Furniture.thumbnail_key)
                .where(Furniture.ai_colors.is_(None), Furniture.thumbnail_key.is_not(None))
                .limit(limit)
            )).all()
        return [(str(fid), key) for fid, key in rows]

    async def fetch(key: str) -> bytes:
        key = storage_key_from(key)
        if key.startswith("http") or key.startswith("/media/"):
            if "/media/" not in key:
                raise FileNotFoundError(key)
            key = key.split("/media/", 1)[1].split("?", 1)[0]
        return await download_file(key)

    async def save(rows: dict[str, list[str]]) -> None:
        async with engine.begin() as conn:
            for fid, colors in rows.items():
                await conn.execute(update(Furniture).where(Furniture.id == uuid.UUID(fid)).values(ai_colors=colors))

    try:
        return await fill_colors(load=load, fetch=fetch, save=save)
    finally:
        await engine.dispose()


@app.task(name="app.tasks.furniture_colors.fill_furniture_colors", max_retries=0)
def fill_furniture_colors() -> int:
    return asyncio.run(_run())
