"""Send the admin's Telegram notifications (see app/services/admin_notify.py).

The bot token is part of the request URL, so neither the URL nor an httpx error
message is ever logged: only the exception type and Telegram's own description.
"""
from __future__ import annotations

import json
import logging
import time

from celery_app import app

logger = logging.getLogger(__name__)
# httpx logs every request URL at INFO, and the worker runs at -l info: that line
# would carry the bot token. Its warnings and errors carry no URL and still show.
logging.getLogger("httpx").setLevel(logging.WARNING)

_TELEGRAM_API = "https://api.telegram.org"
_TIMEOUT_S = 10
_MAX_TEXT = 4096  # Telegram's limit for one message


def _redis():
    import redis

    from app.config import settings

    return redis.Redis.from_url(settings.REDIS_URL, decode_responses=True)


@app.task(name="app.tasks.admin_notify.flush_admin_notifications", queue="default")
def flush_admin_notifications(kind: str, group: str) -> dict:
    """Send what was collected for *kind*/*group* as one message, once the list
    has been quiet long enough (or has waited MAX_WAIT_S since its first event)."""
    from app.services.admin_notify import MAX_WAIT_S, build_message, keys, quiet_seconds

    items_key, scheduled_key, last_key = keys(kind, group)
    r = _redis()
    now = time.time()
    first = float(r.get(scheduled_key) or now)
    last = float(r.get(last_key) or 0)
    quiet = quiet_seconds(kind)
    if now - last < quiet and now - first < MAX_WAIT_S:
        # Still busy: look again once it has been quiet for `quiet` seconds.
        wait = min(quiet - (now - last), MAX_WAIT_S - (now - first))
        flush_admin_notifications.apply_async(args=[kind, group], countdown=max(1, round(wait)))
        return {"status": "waiting"}

    # Clear the flag before taking the items: an event that lands after this
    # schedules its own flush, one that lands before is taken here.
    r.delete(scheduled_key)
    pipe = r.pipeline(transaction=True)
    pipe.lrange(items_key, 0, -1)
    pipe.delete(items_key)
    raw, _ = pipe.execute()
    items = []
    for x in raw:
        try:
            items.append(json.loads(x))
        except ValueError:
            logger.warning("admin_notify: dropped an unreadable item kind=%s", kind)
    if not items:
        return {"status": "empty"}
    send_admin_telegram.delay(build_message(kind, items))
    return {"status": "queued", "items": len(items)}


@app.task(
    name="app.tasks.admin_notify.send_admin_telegram",
    bind=True,
    max_retries=3,
    default_retry_delay=60,
    queue="default",
)
def send_admin_telegram(self, text: str) -> dict:
    """POST *text* to the admin chat. Network errors, 429 and 5xx are retried;
    anything else is logged and dropped."""
    import httpx

    from app.config import settings
    from app.services.admin_notify import is_configured

    if not is_configured():
        return {"status": "disabled"}

    url = f"{_TELEGRAM_API}/bot{settings.TELEGRAM_ADMIN_BOT_TOKEN.strip()}/sendMessage"
    payload = {
        "chat_id": settings.TELEGRAM_ADMIN_CHAT_ID.strip(),
        "text": text[:_MAX_TEXT],
        "disable_web_page_preview": True,
    }
    try:
        resp = httpx.post(url, json=payload, timeout=_TIMEOUT_S)
    except httpx.HTTPError as exc:
        return _retry(self, f"network error {type(exc).__name__}")

    if resp.status_code == 429 or resp.status_code >= 500:
        delay = None
        try:
            delay = resp.json().get("parameters", {}).get("retry_after")
        except ValueError:
            pass
        return _retry(self, f"telegram answered {resp.status_code}", countdown=delay)
    if resp.status_code != 200:
        try:
            description = resp.json().get("description")
        except ValueError:
            description = None
        logger.warning("admin_notify: telegram refused status=%s description=%s", resp.status_code, description)
        return {"status": "failed", "code": resp.status_code}
    return {"status": "sent"}


def _retry(task, reason: str, countdown=None) -> dict:
    if task.request.retries >= task.max_retries:
        logger.warning("admin_notify: giving up after %d retries: %s", task.request.retries, reason)
        return {"status": "failed", "reason": reason}
    logger.info("admin_notify: retrying: %s", reason)
    kwargs = {"exc": RuntimeError(reason)}
    if countdown:
        kwargs["countdown"] = int(countdown)
    raise task.retry(**kwargs)
