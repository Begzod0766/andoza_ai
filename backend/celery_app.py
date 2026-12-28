from __future__ import annotations

import os

from celery import Celery
from celery.schedules import crontab

REDIS_URL = os.getenv("REDIS_URL", "redis://localhost:6379/0")

# `include` is what actually registers the task modules. autodiscover_tasks()
# below looks for a `tasks` submodule inside each package it is given
# (i.e. app.tasks.tasks), which does not exist here — app/tasks/__init__.py is
# empty and the tasks live in app/tasks/media.py. Without this list both the
# worker and the converter start with an empty [tasks] registry and reject
# every dispatched job as "Received unregistered task of type ...".
app = Celery(
    "uytamir",
    include=["app.tasks.media", "app.tasks.push", "app.tasks.admin_notify", "app.tasks.furniture_styles", "app.tasks.maintenance", "app.tasks.product_describe", "app.tasks.wallpaper_flatten", "app.tasks.ai_concepts", "app.tasks.furniture_colors", "app.tasks.store_downloads"],
)

app.conf.update(
    # Transport
    broker_url=REDIS_URL,
    result_backend=REDIS_URL,
    # Serialization
    task_serializer="json",
    result_serializer="json",
    accept_content=["json"],
    # Timezone
    timezone="Asia/Tashkent",
    enable_utc=True,
    # Task routing
    task_routes={
        # Specific first (dict order = match order): the USDZ→GLB tasks (room +
        # per-object) are CPU-heavy mesh work, so they run on their own queue
        # served only by the converter service.
        "app.tasks.media.convert_room_scan*": {"queue": "converter"},
        "app.tasks.media.optimize_model_glb": {"queue": "converter"},
        "app.tasks.media.*": {"queue": "media"},
        # The AI style pass: a big backfill must not hold up push notifications on
        # `default`, so it has its own queue and its own small worker (styles-worker).
        "app.tasks.furniture_styles.*": {"queue": "styles"},
        "app.tasks.ai.*": {"queue": "ai-gpu"},
        "app.tasks.*": {"queue": "default"},
    },
    # Reliability
    task_acks_late=True,
    task_reject_on_worker_lost=True,
    worker_prefetch_multiplier=1,
    # Result expiry (24 h)
    result_expires=86400,
)

# Periodic tasks, run by the `beat` service (docker-compose.prod.yml), in the
# Asia/Tashkent timezone set above.
app.conf.beat_schedule = {
    # Independent jobs so an outage at one store cannot block the other.
    **{
        f"sync-store-downloads-{platform}": {
            "task": "app.tasks.store_downloads.sync_store_downloads",
            "args": (platform,),
            "schedule": crontab(hour="*/6", minute=10),
            "options": {"expires": 3600},
        }
        for platform in ("ios", "android")
    },
    # Guests nobody uses any more (spec 2026-11-20 mehmon rejimi).
    "cleanup-stale-guests": {
        "task": "app.tasks.maintenance.cleanup_stale_guests",
        "schedule": crontab(hour=4, minute=0),
    },
    # Request log rows past REQUEST_LOG_RETENTION_DAYS (spec 2026-12-05-sorovlar-jurnali).
    "cleanup-request-logs": {
        "task": "app.tasks.maintenance.cleanup_request_logs",
        "schedule": crontab(hour=4, minute=30),
    },
    # Studio user events past USER_EVENTS_RETENTION_DAYS (spec 2026-12-09-studio-user-events).
    "cleanup-user-events": {
        "task": "app.tasks.maintenance.cleanup_user_events",
        "schedule": crontab(hour=4, minute=45),
    },
    # furniture.ai_colors of models not read yet (AI design fidelity, prod test 2026-12-19): free, from
    # the pixels; the first run after the deploy reads the whole catalog.
    "fill-furniture-colors": {
        "task": "app.tasks.furniture_colors.fill_furniture_colors",
        "schedule": crontab(minute="*/20"),
    },
    # The AI design's inspiration pictures past AI_INSPIRATION_RETENTION_DAYS, or of a deleted room
    # (spec 2026-12-18 «AI o'zi chizgan ilhom»).
    "cleanup-ai-inspiration": {
        "task": "app.tasks.maintenance.cleanup_ai_inspiration",
        "schedule": crontab(hour=5, minute=0),
    },
}

app.autodiscover_tasks(["app.tasks"])
