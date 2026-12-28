"""Read daily user installs and campaign acquisitions from Play bulk reports.

https://support.google.com/googleplay/android-developer/answer/6135870?hl=en
"""
from __future__ import annotations

import csv
import io
import re
from datetime import date, timedelta
from urllib.parse import quote

import httpx
from google.auth.exceptions import GoogleAuthError, TransportError
from google.auth.transport.requests import Request
from google.oauth2.service_account import Credentials

from app.services.store_reports import StoreResult

_PACKAGE = "andozaai.com"
_MAX_BYTES = 16 * 1024 * 1024
_OAUTH = "https://oauth2.googleapis.com/token"
_SCOPE = "https://www.googleapis.com/auth/devstorage.read_only"


class PlayReportError(Exception):
    def __init__(self, reason: str):
        super().__init__(reason)
        self.reason = reason


def _token(account: dict) -> str:
    if not (
        isinstance(account, dict)
        and account.get("type") == "service_account"
        and account.get("token_uri") == _OAUTH
        and account.get("universe_domain", "googleapis.com") == "googleapis.com"
        and str(account.get("client_email", "")).endswith(".iam.gserviceaccount.com")
    ):
        raise PlayReportError("access")
    try:
        creds = Credentials.from_service_account_info(account, scopes=[_SCOPE])
        request = Request()

        def refresh(url, **kwargs):
            if url != _OAUTH:
                raise PlayReportError("access")
            kwargs.update(timeout=15, allow_redirects=False)
            return request(url=url, **kwargs)

        creds.refresh(refresh)
        if not creds.token:
            raise PlayReportError("access")
        return creds.token
    except TransportError:
        raise PlayReportError("unavailable") from None
    except (GoogleAuthError, TypeError, ValueError, KeyError):
        raise PlayReportError("access") from None


def _read(client: httpx.Client, bucket: str, month: str, campaign: bool) -> bytes:
    kind, dimension = ("store_performance", "traffic_source") if campaign else ("installs", "country")
    path = quote(f"stats/{kind}/{kind}_{_PACKAGE}_{month}_{dimension}.csv", safe="")
    url = f"https://storage.googleapis.com/storage/v1/b/{bucket}/o/{path}"
    try:
        with client.stream("GET", url, params={"alt": "media"}) as response:
            if response.status_code == 404:
                raise PlayReportError("pending")
            if response.status_code in (401, 403):
                raise PlayReportError("access")
            if response.status_code != 200:
                raise PlayReportError("unavailable")
            data = bytearray()
            for chunk in response.iter_bytes(chunk_size=65536):
                if len(data) + len(chunk) > _MAX_BYTES:
                    raise PlayReportError("invalid_report")
                data.extend(chunk)
            return bytes(data)
    except httpx.HTTPError:
        raise PlayReportError("unavailable") from None


def _parse(data: bytes, month: str, since: date, until: date, campaign: bool) -> dict[date, int]:
    """Use a single mutually exclusive breakdown. Keep suppressed days absent."""
    encoding = "utf-16" if data.startswith((b"\xff\xfe", b"\xfe\xff")) else (
        "utf-16-le" if data[1:2] == b"\0" else "utf-8-sig"
    )
    metric = "store listing acquisitions" if campaign else "daily user installs"
    dimensions = ["traffic source", "search term", "utm source", "utm campaign"] if campaign else ["country"]
    totals: dict[date, int] = {}
    seen, hidden = set(), set()
    try:
        rows = csv.reader(io.TextIOWrapper(io.BytesIO(data), encoding=encoding, newline=""), strict=True)
        header = [col.strip().casefold() for col in next(rows, [])]
        required = ["date", "package name", metric, *dimensions]
        if any(header.count(field) != 1 for field in required):
            raise ValueError()
        indices = [header.index(field) for field in required]
        for row in rows:
            if not row:
                continue
            if len(row) != len(header):
                raise ValueError()
            raw_day, package, value, *parts = (row[i] for i in indices)
            if raw_day.strip().casefold() == "date":
                raise ValueError()  # Concatenated exports are not a single snapshot.
            if package != _PACKAGE:
                continue
            if campaign and (parts[3] != "andoza_landing" or parts[2] not in ("andozaai.uz", "Other", "")):
                continue
            day = date.fromisoformat(raw_day)
            if raw_day != day.isoformat() or day.strftime("%Y%m") != month:
                raise ValueError()
            if not since <= day <= until:
                continue
            key = (day, *parts)
            if key in seen or not parts[0].strip():
                raise ValueError()
            seen.add(key)
            value = value.strip()
            if value.casefold() in {"", "-", "—", "*", "n/a", "suppressed"} or re.fullmatch(r"<\s*\d+", value):
                hidden.add(day)
            elif re.fullmatch(r"[0-9]{1,9}", value):
                totals[day] = totals.get(day, 0) + int(value)
            else:
                raise ValueError()
    except (csv.Error, ValueError):
        raise PlayReportError("invalid_report") from None
    return {day: n for day, n in totals.items() if day not in hidden}


def fetch_play(since: date, until: date, *, bucket: str, account: dict) -> StoreResult:
    if not isinstance(bucket, str) or not re.fullmatch(r"pubsite_prod_(?:rev_)?[0-9]+", bucket):
        return StoreResult({}, {}, "error", "access")
    try:
        token = _token(account)
    except PlayReportError as exc:
        return StoreResult({}, {}, "error", exc.reason)
    overall, landing = {}, {}
    failures = set()
    months = {(since + timedelta(days=i)).strftime("%Y%m") for i in range((until - since).days + 1)}
    with httpx.Client(headers={"Authorization": f"Bearer {token}"}, timeout=18, follow_redirects=False) as client:
        for month in sorted(months, reverse=True):
            for campaign, dest in ((False, overall), (True, landing)):
                try:
                    data = _read(client, bucket, month, campaign)
                    dest.update(_parse(data, month, since, until, campaign))
                except PlayReportError as exc:
                    failures.add(exc.reason)
    for reason in ("access", "invalid_report", "unavailable"):
        if reason in failures:
            return StoreResult(overall, landing, "partial" if overall or landing else "error", reason)
    if overall and landing:
        return StoreResult(overall, landing, "ok")
    return StoreResult(overall, landing, "partial" if overall or landing else "pending", "pending")
