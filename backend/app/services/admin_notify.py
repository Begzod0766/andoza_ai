"""Tell the admin in Telegram that something waits for them (spec 2026-12-12).

A request only records the event: after its transaction commits, the event is
pushed onto a Redis list and, if no flush is scheduled for that list yet, one is
(``app.tasks.admin_notify``). The flush waits until the list has been quiet for
a while, so a seller uploading 50 models produces one message, not 50.

Everything here is best effort. With no bot token or chat id nothing is
recorded at all, and any failure (Redis, the broker, Telegram) is only logged:
the upload or order that triggered it has already been saved.
"""
from __future__ import annotations

import json
import time

import structlog

logger = structlog.get_logger(__name__)

# What the admin is told about. The value is the /dokon tab the message links to
# (None: there is no page for it yet).
KINDS: dict[str, str | None] = {
    "store_application": "moderation",
    "usta_application": "moderation",
    "product": "moderation",
    "store_update": "stores",
    "order": "orders",
    "report": None,
}

# A burst stops when no new event came for this long. Products use the
# ADMIN_NOTIFY_DEBOUNCE_S setting (a seller uploads them one by one); the rest
# only merge double taps and near-simultaneous events.
_SHORT_QUIET_S = 30
# However busy the list is, it is sent this long after its first event.
MAX_WAIT_S = 15 * 60
# Items listed by name in one message; the rest are counted.
MAX_LISTED = 10

_PREFIX = "admin_notify"


def is_configured() -> bool:
    from app.config import settings

    return bool(settings.TELEGRAM_ADMIN_BOT_TOKEN.strip() and settings.TELEGRAM_ADMIN_CHAT_ID.strip())


def quiet_seconds(kind: str) -> int:
    from app.config import settings

    if kind in ("product", "store_update"):
        return max(1, settings.ADMIN_NOTIFY_DEBOUNCE_S)
    return _SHORT_QUIET_S


def keys(kind: str, group: str) -> tuple[str, str, str]:
    """``(items list, scheduled flag holding the first event's time, last event's time)``."""
    base = f"{_PREFIX}:{kind}:{group}"
    return f"{base}:items", f"{base}:scheduled", f"{base}:last"


def notify_admin(db, kind: str, item: dict, group: str = "all") -> None:
    """Record *item* for the admin once *db*'s transaction commits. Items with the
    same *kind* and *group* (e.g. one shop's uploads) go out in one message.
    Never raises."""
    try:
        if kind not in KINDS or not is_configured():
            return
        from app.database import run_after_commit

        async def _admin_notify_hook() -> None:
            await enqueue(kind, group, item)

        run_after_commit(db, _admin_notify_hook)
    except Exception as exc:  # noqa: BLE001 - a notification must never break the request
        logger.warning("admin_notify_record_failed", kind=kind, error=type(exc).__name__)


async def enqueue(kind: str, group: str, item: dict) -> None:
    """Push *item* and schedule a flush if none is pending. Never raises."""
    from app.core.cache import get_redis

    items_key, scheduled_key, last_key = keys(kind, group)
    try:
        redis = get_redis()
        now = time.time()
        await redis.rpush(items_key, json.dumps(item, ensure_ascii=False))
        await redis.expire(items_key, 24 * 3600)
        await redis.set(last_key, str(now), ex=24 * 3600)
        if not await redis.set(scheduled_key, str(now), nx=True, ex=MAX_WAIT_S + 3600):
            return  # a flush is already on its way and will take this item too
        try:
            from app.tasks.admin_notify import flush_admin_notifications

            flush_admin_notifications.apply_async(args=[kind, group], countdown=quiet_seconds(kind))
        except Exception:
            await redis.delete(scheduled_key)  # let the next event try again
            raise
    except Exception as exc:  # noqa: BLE001
        logger.warning("admin_notify_enqueue_failed", kind=kind, group=group, error=type(exc).__name__)


# --------------------------------------------------------------------------- #
# Message text
# --------------------------------------------------------------------------- #

def _base_url() -> str:
    from app.config import settings

    return (settings.PUBLIC_BASE_URL or "https://andozaai.uz").rstrip("/")


def _money(uzs) -> str:
    try:
        return f"{int(uzs):,}".replace(",", " ") + " so'm"
    except (TypeError, ValueError):
        return "—"


def _q(name) -> str:
    return f"«{(name or '—').strip()}»"


def _listed(lines: list[str]) -> list[str]:
    shown = [f"• {line}" for line in lines[:MAX_LISTED]]
    if len(lines) > MAX_LISTED:
        shown.append(f"… va yana {len(lines) - MAX_LISTED} ta")
    return shown


def _again(item: dict) -> str:
    return " (qayta yuborildi)" if item.get("resubmit") else ""


def _store_line(item: dict) -> str:
    extra = ", ".join(x for x in (item.get("district"), item.get("phone")) if x)
    return f"{_q(item.get('name'))}{' — ' + extra if extra else ''}{_again(item)}"


def _usta_line(item: dict) -> str:
    extra = ", ".join(x for x in (item.get("category"), item.get("district"), item.get("phone")) if x)
    return f"{item.get('name') or '—'}{' — ' + extra if extra else ''}{_again(item)}"


def _product_line(item: dict) -> str:
    label = "oboy" if item.get("type") == "wallpaper" else "model"
    price = f" — {_money(item['price_uzs'])}" if item.get("price_uzs") else ""
    return f"{item.get('name') or '—'} ({label}){price}{_again(item)}"


def _order_line(item: dict) -> str:
    shop = _q(item.get("store_name")) if item.get("store_name") else "do'konsiz (siz ko'rib chiqasiz)"
    count = item.get("line_count")
    lines = f", {count} ta mahsulot" if count else ""
    return f"{shop} — {_money(item.get('total_uzs'))}{lines} (#{str(item.get('order_id', ''))[:8]})"


def _report_line(item: dict) -> str:
    details = f": {item['details'][:80]}" if item.get("details") else ""
    return f"{item.get('target_type') or '—'} — {item.get('reason') or '—'}{details}"


def _count(n: int, one: str, many: str) -> str:
    return one if n == 1 else f"{n} ta {many}"


def build_message(kind: str, items: list[dict]) -> str:
    """The Uzbek text for a non-empty batch of one *kind* (and one group)."""
    n = len(items)
    if kind == "store_application":
        head = "🏪 " + _count(n, "Yangi do'kon arizasi", "yangi do'kon arizasi")
        body = [_store_line(i) for i in items]
        cta = "Tasdiqlash"
    elif kind == "usta_application":
        head = "👷 " + _count(n, "Yangi usta arizasi", "yangi usta arizasi")
        body = [_usta_line(i) for i in items]
        cta = "Tasdiqlash"
    elif kind == "product":
        models = sum(1 for i in items if i.get("type") != "wallpaper")
        oboys = n - models
        what = " va ".join(x for x in (f"{models} ta model" if models else "", f"{oboys} ta oboy" if oboys else "") if x)
        head = f"📦 {_q(items[0].get('store_name'))} do'koni {what} yukladi — tasdiq kutmoqda"
        body = [_product_line(i) for i in items]
        cta = "Moderatsiya"
    elif kind == "store_update":
        fields = sorted({f for i in items for f in i.get("fields") or []})
        head = f"✏️ {_q(items[0].get('store_name'))} do'koni ma'lumotini o'zgartirdi"
        body = [f"O'zgargan: {', '.join(fields)}"] if fields else []
        cta = "Do'konlar"
    elif kind == "order":
        head = "🛒 " + _count(n, "Yangi buyurtma", "yangi buyurtma")
        body = [_order_line(i) for i in items]
        cta = "Buyurtmalar"
    elif kind == "report":
        head = "🚩 " + _count(n, "Yangi shikoyat", "yangi shikoyat")
        body = [_report_line(i) for i in items]
        cta = None
    else:
        raise ValueError(f"unknown admin notification kind: {kind}")

    parts = [head]
    if body:
        parts += ["", *(_listed(body) if kind != "store_update" else body)]
    tab = KINDS.get(kind)
    if cta and tab:
        parts += ["", f"{cta}: {_base_url()}/dokon?tab={tab}"]
    return "\n".join(parts)
