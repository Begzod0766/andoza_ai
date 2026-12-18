"""Queue the AI designer's description of a shop wallpaper or floor product (app.tasks.product_describe).

Best-effort, like the furniture style queue: the approval or upload has succeeded already, and an
undescribed product is still offered. A broker that is down costs the description, never the request.
"""
from __future__ import annotations

from typing import Literal

import structlog
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import run_after_commit

log = structlog.get_logger(__name__)

# The material categories worth describing: the floors the designer offers.
DESCRIBED_CATEGORIES = ("laminat", "parket", "plitka")


def enqueue_describe(kind: Literal["oboy", "material"], row_id: str) -> None:
    try:
        from app.tasks import product_describe

        product_describe.describe_product_task.delay(kind, row_id)
    except Exception as exc:  # noqa: BLE001 — broker down, Celery missing: keep the request
        log.warning("product_describe_enqueue_failed", kind=kind, row_id=row_id, error=str(exc))


def enqueue_describe_after_commit(db: AsyncSession, kind: Literal["oboy", "material"], row_id: str) -> None:
    """The same once this request's transaction has committed (before, the task may not see the row)."""
    async def _hook() -> None:
        enqueue_describe(kind, row_id)

    try:
        run_after_commit(db, _hook)
    except Exception as exc:  # noqa: BLE001 — best-effort: the write itself must not fail
        log.warning("product_describe_hook_failed", kind=kind, row_id=row_id, error=str(exc))


def describe_material_after_commit(db: AsyncSession, material) -> None:
    """For a material: only a floor category is described (the task checks the rest)."""
    if getattr(material, "category", None) in DESCRIBED_CATEGORIES:
        enqueue_describe_after_commit(db, "material", str(material.id))
