"""Queue the automatic «Fotoni tekislash» pass for a shop wallpaper's new photo (app.tasks.wallpaper_flatten).

Best-effort, like the describe queue: the upload has succeeded already, and a photo that is not
evened out is still a usable oboy. A broker that is down costs the pass, never the request.
"""
from __future__ import annotations

import structlog
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import run_after_commit

log = structlog.get_logger(__name__)


def enqueue_auto_flatten(wallpaper_id: str, storage_key: str) -> None:
    try:
        from app.tasks import wallpaper_flatten

        wallpaper_flatten.auto_flatten_task.delay(wallpaper_id, storage_key)
    except Exception as exc:  # noqa: BLE001 — broker down, Celery missing: keep the request
        log.warning("wallpaper_auto_flatten_enqueue_failed", wallpaper_id=wallpaper_id, error=str(exc))


def auto_flatten_after_commit(db: AsyncSession, w) -> None:
    """The same once this request's transaction has committed (before, the task may not see the row).

    Only for a shop's oboy whose photo is as uploaded (``flattened`` off): a seller who switched
    «Fotoni tekislash» on in the form had it done at once, in the request.
    """
    if w.kind != "oboy" or w.store_id is None or w.flattened:
        return
    wallpaper_id, storage_key = str(w.id), w.storage_key

    async def _hook() -> None:
        enqueue_auto_flatten(wallpaper_id, storage_key)

    try:
        run_after_commit(db, _hook)
    except Exception as exc:  # noqa: BLE001 — best-effort: the write itself must not fail
        log.warning("wallpaper_auto_flatten_hook_failed", wallpaper_id=wallpaper_id, error=str(exc))
