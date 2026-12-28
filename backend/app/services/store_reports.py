"""Report adapters return only validated daily counts and non-sensitive status codes."""
from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import date
from pathlib import Path

from app.config import settings


@dataclass(frozen=True)
class StoreResult:
    overall: dict[date, int]
    landing: dict[date, int]
    status: str
    reason: str | None = None


def _path(platform: str) -> Path:
    return Path({"ios": settings.APPLE_REPORTS_FILE, "android": settings.PLAY_REPORTS_FILE}[platform])


def store_configured(platform: str) -> bool:
    # The web API never reads a private key. The worker loads the current
    # file for each run, so an atomic key rotation needs no restart.
    try:
        return _path(platform).is_file()
    except OSError:
        return False


def fetch_store(platform: str, since: date, until: date) -> StoreResult:
    if not store_configured(platform):
        return StoreResult({}, {}, "unconfigured", "missing_credentials")
    try:
        path = _path(platform)
        if path.stat().st_size > 65536:
            raise ValueError()
        data = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(data, dict):
            raise ValueError()
        if platform == "ios":
            from app.services.apple_reports import fetch_apple

            credentials = {k: data[k] for k in ("key_id", "issuer_id", "private_key")}
            if not all(isinstance(v, str) and v.strip() for v in credentials.values()):
                raise ValueError()
            return fetch_apple(since, until, **credentials)

        from app.services.play_reports import fetch_play

        return fetch_play(since, until, bucket=data["bucket"], account=data["service_account"])
    except (KeyError, ValueError, TypeError, OSError):
        return StoreResult({}, {}, "error", "access")
    except Exception:
        # Never propagate an exception string containing a signed URL or a token.
        return StoreResult({}, {}, "error", "unavailable")
