"""«Fotoni tekislash» on its own for a shop's new wallpaper photo, in the background (2026-12-18).

Queued after a shop wallpaper's picture is stored (app.services.wallpaper_flatten_queue): a seller's
new oboy or new photo, an admin's upload into a shop. The request does not wait for it.

The photo is measured (app.services.wallpaper_bands.auto_flatten_verdict) and, only when that says
so, rewritten through the same switch the card uses (app.services.wallpaper_photo): the picture as
uploaded goes to ``wallpapers/pre-flatten/…`` first, the evened-out one replaces it under the same
key, ``flattened`` turns on and ``image_rev`` goes up (the URL's ``?v=``). Switching it off on the
card puts the upload back, as for a hand-made switch.

The server's brightness suggestion (``brightness_auto``) is measured again on the evened-out photo,
and when the picture's brightness is that suggestion (``brightness_is_auto``) it takes the new value;
a brightness the shop chose stays.

Left alone: a photo that bands less than 5 %, stripes, a print whose banding repeats (its motif),
one that the evened-out copy does not make clearly better, and a row that changed in the meantime
(another photo, the switch already used by hand, or deleted).

Stripes and ``ai_pattern``: the pattern word is written by app.tasks.product_describe, which runs
when the oboy goes live, i.e. usually AFTER this task (a seller's oboy waits for an admin), and
reads the pattern only with ``AI_DESCRIBE_VISION`` on. So the measurement (``stripe_axis``) is the
guard that always runs; ``ai_pattern == "stripes"``, when it is already known, is honoured too.
No retries: a failure leaves the photo as uploaded.
"""
from __future__ import annotations

import logging
import uuid

from app.config import settings
from celery_app import app

logger = logging.getLogger(__name__)


@app.task(bind=True, max_retries=0)
def auto_flatten_task(self, wallpaper_id: str, storage_key: str) -> dict:
    import asyncio

    return asyncio.run(run_auto_flatten(wallpaper_id, storage_key))


async def run_auto_flatten(wallpaper_id: str, storage_key: str, session_factory=None) -> dict:
    """*storage_key* is the picture the request stored; a row holding another one is skipped.

    Gives {"status": flattened|skipped|failed, "reason": …, "before": %, "after": %}.
    """
    from sqlalchemy import select
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

    from app.models.wallpaper import Wallpaper
    from app.services import wallpaper_photo
    from app.services.wallpaper_bands import auto_flatten_verdict

    engine = None
    if session_factory is None:
        engine = create_async_engine(settings.DATABASE_URL)  # own process/loop
        session_factory = async_sessionmaker(engine, expire_on_commit=False)
    try:
        async with session_factory() as db:
            # Locked while the files are written, so the card's switch waits for this, not races it.
            w = (await db.execute(
                select(Wallpaper).where(Wallpaper.id == uuid.UUID(wallpaper_id)).with_for_update()
            )).scalar_one_or_none()
            if w is None or w.storage_key != storage_key or w.flattened:
                return {"status": "skipped", "reason": "changed"}
            try:
                # The picture before the shop's brightness step (spec 2026-12-19): a POST with a
                # brightness has already brightened the stored copy.
                original = await wallpaper_photo.current_base(w)
                verdict = auto_flatten_verdict(original, None, ai_pattern=getattr(w, "ai_pattern", None))
                if verdict.flatten:
                    flat = await wallpaper_photo.flattened_bytes(original)
                    verdict = auto_flatten_verdict(original, flat, ai_pattern=getattr(w, "ai_pattern", None))
                if not verdict.flatten:
                    logger.info("wallpaper_auto_flatten_skipped id=%s reason=%s before=%.1f after=%s",
                                wallpaper_id, verdict.reason, verdict.before, verdict.after)
                    return {"status": "skipped", "reason": verdict.reason,
                            "before": verdict.before, "after": verdict.after}
                # The suggestion follows the evened-out photo (spec 2026-12-20); the picture takes it
                # only when the shop did not choose a brightness itself.
                auto = await wallpaper_photo.measured_auto(flat)
                if auto is not None:
                    w.brightness_auto = auto
                    if getattr(w, "brightness_is_auto", False):
                        w.brightness = auto
                await wallpaper_photo.write_flattened(w, original, flat)
            except Exception:  # noqa: BLE001 — unreadable, storage down: the upload stays as it came
                logger.exception("wallpaper_auto_flatten_failed id=%s", wallpaper_id)
                await db.rollback()
                return {"status": "failed"}
            await db.commit()
        logger.info("wallpaper_auto_flattened id=%s before=%.1f after=%.1f rev=%s",
                    wallpaper_id, verdict.before, verdict.after, w.image_rev)
        return {"status": "flattened", "reason": verdict.reason,
                "before": verdict.before, "after": verdict.after}
    finally:
        if engine is not None:
            await engine.dispose()
