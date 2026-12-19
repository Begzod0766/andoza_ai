"""Describing a shop wallpaper or floor product for the AI designer, in the background (spec 2026-12-18).

Queued when a product goes live or its picture changes (app.services.product_describe_queue). Only
an eligible product is described (product_description.eligible_*); colours always, the pattern by
one paid vision call only with ``AI_DESCRIBE_VISION``. No retries: a failure leaves the old
description (or none), and the product is still offered by name and colour.
"""
from __future__ import annotations

import logging
import uuid

from app.config import settings
from app.services import product_description as pd
from celery_app import app

logger = logging.getLogger(__name__)


@app.task(bind=True, max_retries=0)
def describe_product_task(self, kind: str, row_id: str) -> dict:
    import asyncio

    return asyncio.run(run_describe(kind, row_id))


async def run_describe(kind: str, row_id: str, session_factory=None) -> dict:
    """*kind* is "oboy" (a Wallpaper) or "material". Gives {"status": described|skipped|failed}."""
    from sqlalchemy import update
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

    from app.models.material import Material
    from app.models.wallpaper import Wallpaper

    engine = None
    if session_factory is None:
        engine = create_async_engine(settings.DATABASE_URL)  # own process/loop
        session_factory = async_sessionmaker(engine, expire_on_commit=False)
    try:
        model = Wallpaper if kind == "oboy" else Material
        query = pd.eligible_wallpapers_query() if kind == "oboy" else pd.eligible_floors_query()
        async with session_factory() as db:
            row = (await db.execute(query.where(model.id == uuid.UUID(row_id)))).scalar_one_or_none()
            if row is None or (kind != "oboy" and not pd.has_face(row)):
                return {"status": "skipped"}
            picture_kind = "oboy" if kind == "oboy" else row.category
            try:
                data = await pd.load_picture(picture_kind, row)
                if data is None:
                    return {"status": "skipped"}
                values = await pd.describe_image(data, picture_kind, vision=settings.AI_DESCRIBE_VISION)
            except Exception:  # noqa: BLE001 — unreadable picture or the model down: keep what it had
                logger.exception("product_describe_failed kind=%s id=%s", kind, row_id)
                return {"status": "failed"}
            if not settings.AI_DESCRIBE_VISION and "ai_pattern" not in values:
                # A new picture's old pattern is no longer known to be right.
                values["ai_pattern"] = None
            await db.execute(update(model).where(model.id == row.id).values(**values))
            await db.commit()
        logger.info("product_described kind=%s id=%s colors=%s pattern=%s",
                    kind, row_id, values.get("ai_colors"), values.get("ai_pattern"))
        return {"status": "described", **{k: v for k, v in values.items() if k != "ai_described_at"}}
    finally:
        if engine is not None:
            await engine.dispose()
