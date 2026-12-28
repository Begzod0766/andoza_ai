"""Request log (spec 2026-12-05-sorovlar-jurnali-design).

``RequestLogMiddleware`` notes every ``/api/`` request — route template,
status, duration, user, a short client tag — into an in-memory queue; a
background task per worker writes the queue to ``request_logs`` in one
multi-row INSERT every 2 s (or at 500 rows). Nothing on the request path
touches the network or the database, and every step is fail-open: the log
never breaks or slows an API call.

Never kept: body, query values, raw path, headers, cookies, tokens, phone,
email. The IP only as a daily-salted HMAC; exception messages are scrubbed.
"""
from __future__ import annotations

import asyncio
import hashlib
import hmac
import re
import time
import uuid
from collections import deque
from datetime import datetime, timezone
from typing import Any

import structlog

from app.config import settings

logger = structlog.get_logger(__name__)

_QUEUE_MAX = 10_000
_BATCH = 500
_FLUSH_EVERY_S = 2.0

# Its own reads would flood the log while the admin page auto-refreshes.
_SKIP_PREFIXES = ("/api/v1/admin/request-logs",)

_queue: deque[dict[str, Any]] = deque(maxlen=_QUEUE_MAX)
_wake: asyncio.Event | None = None
_task: asyncio.Task | None = None

_REQUEST_ID_RE = re.compile(r"^[A-Za-z0-9-]{8,64}$")
_VERSION_RE = re.compile(r"^[0-9A-Za-z.+_-]{1,20}$")


# --------------------------------------------------------------------------
# What gets recorded
# --------------------------------------------------------------------------

_SCRUBBERS = (
    (re.compile(r"eyJ[\w-]+\.[\w-]+\.[\w-]*"), "***"),  # JWT
    (re.compile(r"(?i)bearer\s+\S+"), "Bearer ***"),
    (re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+"), "***@***"),  # email
    (re.compile(r"\+?\d[\d\s().-]{5,}\d"), "***"),  # phone / long numbers
)


def scrub(message: str, limit: int = 300) -> str:
    """An exception message with tokens, emails and phone-like numbers masked."""
    for pattern, repl in _SCRUBBERS:
        message = pattern.sub(repl, message)
    message = " ".join(message.split())
    return message[:limit]


def _version(raw: str) -> str:
    m = re.match(r"(\d+)(?:\.(\d+))?", raw)
    if not m:
        return ""
    return m.group(1) + (f".{m.group(2)}" if m.group(2) else "")


def classify_client(user_agent: str, client_type: str = "") -> tuple[str, str | None]:
    """(platform, short client tag) from the User-Agent.

    platform is web / mobile / bot / other. The Flutter app sends
    ``X-Client-Type: mobile`` and Dart's ``Dart/3.5 (dart:io)`` agent.
    """
    ua = user_agent or ""
    low = ua.lower()
    if client_type.strip().lower() == "mobile" or low.startswith("dart/"):
        m = re.match(r"dart/([\d.]+)", low)
        return "mobile", (f"Dart {_version(m.group(1))}" if m else "Flutter")
    if any(b in low for b in ("bot", "crawler", "spider", "slurp", "curl/", "python-", "httpx", "wget")):
        name = re.split(r"[/\s;]", ua.strip(), maxsplit=1)[0] if ua.strip() else "bot"
        return "bot", name[:40] or None
    if "mozilla/" not in low:
        return "other", (re.split(r"[\s;]", ua.strip(), maxsplit=1)[0][:40] or None) if ua.strip() else None

    if "edg/" in low:
        browser = "Edge"
    elif "opr/" in low or "opera" in low:
        browser = "Opera"
    elif "yabrowser" in low:
        browser = "Yandex"
    elif "firefox/" in low or "fxios" in low:
        browser = "Firefox"
    elif "chrome/" in low or "crios" in low:
        browser = "Chrome"
    elif "safari/" in low:
        browser = "Safari"
    else:
        browser = "Browser"

    if "iphone" in low or "ipad" in low or "ipod" in low:
        os_name = "iOS"
    elif "android" in low:
        os_name = "Android"
    elif "windows" in low:
        os_name = "Windows"
    elif "mac os" in low or "macintosh" in low:
        os_name = "macOS"
    elif "linux" in low:
        os_name = "Linux"
    else:
        os_name = ""
    return "web", f"{browser}·{os_name}" if os_name else browser


_MOBILE_PLATFORMS = {"ios": "iOS", "android": "Android"}


def mobile_platform(raw_platform: str, version: str) -> tuple[str, str] | None:
    """(platform, client) from the app's own headers: ``X-Client-Platform:
    ios|android`` and ``X-App-Version: 1.0.5+38`` give ("ios", "iOS · 1.0.5+38").
    Anything outside the whitelist is ignored (None), so older app builds
    without the header fall back to the User-Agent. *version* is already
    checked against _VERSION_RE (or empty)."""
    key = raw_platform.strip().lower()[:16]
    name = _MOBILE_PLATFORMS.get(key)
    if name is None:
        return None
    return key, f"{name} · {version}" if version else name


def hash_ip(ip: str | None, now: datetime) -> str | None:
    """16 hex of HMAC(SECRET_KEY, day + IP): the same client within a day
    groups together, the IP itself cannot be read back."""
    if not ip:
        return None
    msg = f"{now:%Y-%m-%d}|{ip}".encode()
    return hmac.new(settings.SECRET_KEY.encode(), msg, hashlib.sha256).hexdigest()[:16]


def _header(headers: list[tuple[bytes, bytes]], name: bytes) -> str:
    for key, value in headers:
        if key.lower() == name:
            return value.decode("latin-1")
    return ""


def _client_ip(scope: dict, headers: list[tuple[bytes, bytes]]) -> str | None:
    if settings.TRUST_PROXY_HEADERS:
        forwarded = _header(headers, b"x-forwarded-for")
        if forwarded:
            return forwarded.split(",")[0].strip() or None
    client = scope.get("client")
    return client[0] if client else None


def _route_template(scope: dict) -> str:
    # FastAPI 0.141 keeps routers included with a prefix as nested routers:
    # scope["route"] is the router-relative route ("/admin/orders"), and the
    # full template ("/api/v1/admin/orders") is on the effective route context.
    fastapi_scope = scope.get("fastapi")
    context = fastapi_scope.get("effective_route_context") if isinstance(fastapi_scope, dict) else None
    path = getattr(context, "path_format", None)
    if not path:
        route = scope.get("route")
        path = getattr(route, "path_format", None) or getattr(route, "path", None)
    return str(path)[:200] if path else "<unmatched>"


def _user_id(scope: dict, headers: list[tuple[bytes, bytes]]) -> uuid.UUID | None:
    """The user get_current_user confirmed; for a public endpoint, the
    subject of a valid access token (signature checked, no DB read)."""
    state = scope.get("state") or {}
    confirmed = state.get("log_user_id") if isinstance(state, dict) else None
    if confirmed is not None:
        return confirmed
    token = ""
    cookie = _header(headers, b"cookie")
    if cookie:
        m = re.search(r"(?:^|;\s*)token=([^;]+)", cookie)
        token = m.group(1) if m else ""
    if not token:
        auth = _header(headers, b"authorization")
        if auth[:7].lower() == "bearer ":
            token = auth[7:].strip()
    if not token:
        return None
    from app.core.security import access_token_claims

    claims = access_token_claims(token)
    try:
        return uuid.UUID(str(claims["sub"])) if claims and claims.get("sub") else None
    except ValueError:
        return None


# --------------------------------------------------------------------------
# Middleware
# --------------------------------------------------------------------------


class RequestLogMiddleware:
    """Pure ASGI (not BaseHTTPMiddleware): streams and background tasks pass
    through untouched. All the bookkeeping happens after the response is sent."""

    def __init__(self, app) -> None:
        self.app = app

    async def __call__(self, scope, receive, send) -> None:
        path = scope.get("path", "") if scope.get("type") == "http" else ""
        if (
            not settings.REQUEST_LOG_ENABLED
            or not path.startswith("/api/")
            or scope.get("method") == "OPTIONS"
            or path.startswith(_SKIP_PREFIXES)
            # Never reattach an account or IP hash to an anonymous landing event.
            or path.rstrip("/") == "/api/v1/events/landing"
        ):
            await self.app(scope, receive, send)
            return

        headers = scope.get("headers") or []
        asked = _header(headers, b"x-request-id")
        request_id = asked.replace("-", "")[:32] if _REQUEST_ID_RE.match(asked) else uuid.uuid4().hex
        try:
            import sentry_sdk

            sentry_sdk.set_tag("request_id", request_id)
        except Exception:  # noqa: BLE001 — Sentry must never break a request
            pass

        started_at = datetime.now(timezone.utc)
        t0 = time.perf_counter()
        info: dict[str, Any] = {"status": None, "bytes": 0}

        async def send_wrapper(message) -> None:
            if message["type"] == "http.response.start":
                info["status"] = message["status"]
                message.setdefault("headers", [])
                message["headers"] = list(message["headers"]) + [(b"x-request-id", request_id.encode())]
            elif message["type"] == "http.response.body":
                info["bytes"] += len(message.get("body", b""))
            await send(message)

        error: BaseException | None = None
        try:
            await self.app(scope, receive, send_wrapper)
        except Exception as exc:
            error = exc
            raise
        finally:
            try:
                _note(scope, headers, request_id, started_at, t0, info, error)
            except Exception as exc:  # noqa: BLE001
                logger.warning("request_log_note_failed", error=type(exc).__name__)


def _note(scope, headers, request_id, started_at, t0, info, error) -> None:
    status = info["status"] if info["status"] is not None else 500
    if error is not None:
        status = 500
    version = _header(headers, b"x-app-version").strip()
    version = version if _VERSION_RE.match(version) else ""
    platform, client = classify_client(_header(headers, b"user-agent"), _header(headers, b"x-client-type"))
    mobile = mobile_platform(_header(headers, b"x-client-platform"), version)
    if mobile is not None:
        platform, client = mobile
    record({
        "created_at": started_at,
        "method": str(scope.get("method", ""))[:8],
        "route": _route_template(scope),
        "status": int(status),
        "duration_ms": int((time.perf_counter() - t0) * 1000),
        "user_id": _user_id(scope, headers),
        "request_id": request_id,
        "response_bytes": info["bytes"] or None,
        "platform": platform,
        "client": client[:40] if client else None,
        "app_version": version or None,
        "ip_hash": hash_ip(_client_ip(scope, headers), started_at),
        "error_type": type(error).__name__[:80] if error is not None else None,
        "error_message": scrub(str(error)) or None if error is not None else None,
    })


# --------------------------------------------------------------------------
# Queue and writer
# --------------------------------------------------------------------------


def record(row: dict[str, Any]) -> None:
    _queue.append(row)  # full → the oldest is dropped (deque maxlen)
    if _wake is not None and len(_queue) >= _BATCH:
        _wake.set()


def drain(limit: int = _BATCH) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    while _queue and len(rows) < limit:
        rows.append(_queue.popleft())
    return rows


def pending() -> int:
    return len(_queue)


async def flush(session_factory=None) -> int:
    """Write what is queued, a batch at a time. A failed batch is logged and
    dropped: the log must never pile up or take the API down with it."""
    from sqlalchemy import insert

    from app.models.request_log import RequestLog

    if session_factory is None:
        from app.database import AsyncSessionLocal as session_factory  # noqa: N813

    written = 0
    while rows := drain():
        try:
            async with session_factory() as db:
                await db.execute(insert(RequestLog), rows)
                await db.commit()
            written += len(rows)
        except Exception as exc:  # noqa: BLE001
            logger.warning("request_log_flush_failed", rows=len(rows), error=type(exc).__name__)
    return written


async def _loop() -> None:
    assert _wake is not None
    while True:
        try:
            await asyncio.wait_for(_wake.wait(), timeout=_FLUSH_EVERY_S)
        except asyncio.TimeoutError:
            pass
        _wake.clear()
        await flush()


def start_writer() -> None:
    global _wake, _task
    if _task is not None and not _task.done():
        return
    _wake = asyncio.Event()
    _task = asyncio.get_running_loop().create_task(_loop(), name="request-log-writer")


async def stop_writer() -> None:
    global _task, _wake
    if _task is not None:
        _task.cancel()
        try:
            await _task
        except (asyncio.CancelledError, Exception):  # noqa: BLE001
            pass
    _task, _wake = None, None
    await flush()
