"""App Store Connect daily first-time downloads for Andoza.

https://developer.apple.com/documentation/analytics-reports/app-download
https://developer.apple.com/documentation/analytics-reports/data-completeness-corrections
"""
from __future__ import annotations

import csv
import gzip
import hashlib
import io
import json
import re
import time
import zlib
from datetime import date
from typing import TYPE_CHECKING, Iterator

import httpx
from jose import jwt

if TYPE_CHECKING:
    from app.services.store_reports import StoreResult

_APP = "6833439406"
_CAMPAIGN = "andoza_landing"
_API = "https://api.appstoreconnect.apple.com"
_REQUESTS = "/v1/analyticsReportRequests"
_STANDARD = "App Downloads Standard"
_DETAILED = "App Downloads Detailed"
_REPORT_TYPES = {
    _STANDARD: _STANDARD, "App Store Downloads Standard": _STANDARD,
    _DETAILED: _DETAILED, "App Store Downloads Detailed": _DETAILED,
}
_MAX_COMPRESSED = 8 * 1024 * 1024
_MAX_EXPANDED = 32 * 1024 * 1024
# Apple's documented signed segment URLs use regional ASP buckets.
_ASP = re.compile(r"asp-(?:(?:prod|qa)-)?(?P<region>[a-z]{2}-[a-z]+-\d)\.s3\.(?P=region)\.amazonaws\.com")


class AppleReportError(Exception):
    """Expose a short reason only. Apple URLs can carry signed credentials."""

    def __init__(self, reason: str):
        super().__init__(reason)
        self.reason = reason


def _token(key_id: str, issuer_id: str, private_key: str) -> str:
    if not (key_id.strip() and issuer_id.strip() and private_key.strip()):
        raise AppleReportError("access")
    now = int(time.time())
    try:
        return jwt.encode(
            {"iss": issuer_id.strip(), "iat": now, "exp": now + 900, "aud": "appstoreconnect-v1"},
            private_key.strip().replace("\\n", "\n"),
            algorithm="ES256",
            headers={"kid": key_id.strip(), "typ": "JWT"},
        )
    except Exception:
        # Invalid PEMs can cause errors containing the supplied key.
        raise AppleReportError("access") from None


def _url(value: str, *, api_path: str | None = None) -> httpx.URL:
    if not isinstance(value, str) or not value.startswith("https://") or len(value) > 16384:
        raise AppleReportError("invalid_report")
    try:
        url = httpx.URL(value)
    except httpx.InvalidURL:
        raise AppleReportError("invalid_report") from None
    if url.userinfo or url.fragment or url.port is not None or "\\" in value:
        raise AppleReportError("invalid_report")
    if api_path is not None:
        # A pagination URL may only change the query of this same collection.
        if value.partition("?")[0] != _API + api_path:
            raise AppleReportError("invalid_report")
    elif not (url.host.endswith(".apple.com") or (
        _ASP.fullmatch(url.host) and url.path.startswith("/reports/")
    )):
        raise AppleReportError("invalid_report")
    return url


def _get_bytes(response: httpx.Response, cap: int, deadline: float) -> bytes:
    # Read raw bytes so gzip expansion is always bounded, even if the server
    # sends a Content-Encoding header in addition to the .gz file extension.
    chunks = [response.content] if response.is_stream_consumed else response.iter_raw()
    data = bytearray()
    for chunk in chunks:
        if time.monotonic() > deadline:
            raise AppleReportError("unavailable")
        if len(data) + len(chunk) > cap:
            raise AppleReportError("invalid_report")
        data.extend(chunk)
    return bytes(data)


class _Reports:
    def __init__(self, transport: httpx.BaseTransport, token: str):
        self.transport = transport
        self.token = token
        self.deadline = time.monotonic() + 150
        self.remaining = 512

    def _read(self, url: httpx.URL, *, download: bool = False, create: bool = False) -> bytes:
        if self.remaining <= 0 or time.monotonic() > self.deadline:
            raise AppleReportError("unavailable")
        self.remaining -= 1
        headers = {"Accept-Encoding": "identity"}
        if not download:
            headers["Authorization"] = f"Bearer {self.token}"
        payload = None
        if create:
            payload = {"data": {
                "type": "analyticsReportRequests",
                "attributes": {"accessType": "ONGOING"},
                "relationships": {"app": {"data": {"type": "apps", "id": _APP}}},
            }}
        request = httpx.Request(
            "POST" if create else "GET", url, headers=headers, json=payload,
            extensions={"timeout": httpx.Timeout(15, connect=5).as_dict()},
        )
        # The sync transport makes exactly one request. No redirects, cookies,
        # or httpx.Client INFO logs with a segment's signed query string.
        try:
            response = self.transport.handle_request(request)
            try:
                status = response.status_code
                if status in (401, 403) and not download:
                    raise AppleReportError("access")
                if create and status == 409:
                    # Another worker may have created the request after our GET.
                    raise AppleReportError("pending")
                if status != (201 if create else 200):
                    raise AppleReportError("unavailable")
                return _get_bytes(response, _MAX_COMPRESSED if download else 2 * 1024 * 1024, self.deadline)
            finally:
                response.close()
        except (httpx.HTTPError, OSError):
            raise AppleReportError("unavailable") from None

    def resources(self, path: str, **filters: str) -> Iterator[tuple[str, dict]]:
        params = {"limit": "200", **{f"filter[{k}]": v for k, v in filters.items()}}
        url = httpx.URL(_API + path, params=params)
        seen_pages = set()
        seen_ids = set()
        while True:
            if url in seen_pages:
                raise AppleReportError("invalid_report")
            seen_pages.add(url)
            try:
                page = json.loads(self._read(url))
            except (ValueError, RecursionError):
                raise AppleReportError("invalid_report") from None
            if not isinstance(page, dict) or not isinstance(page.get("data"), list):
                raise AppleReportError("invalid_report")
            for row in page["data"]:
                if not isinstance(row, dict) or not isinstance(row.get("attributes"), dict):
                    raise AppleReportError("invalid_report")
                key = row.get("id")
                if not isinstance(key, str) or not re.fullmatch(r"[a-zA-Z0-9_-]{1,200}", key):
                    raise AppleReportError("invalid_report")
                if key not in seen_ids:
                    seen_ids.add(key)
                    yield key, row["attributes"]
            links = page.get("links", {})
            if not isinstance(links, dict):
                raise AppleReportError("invalid_report")
            if links.get("next") is None:
                return
            url = _url(links["next"], api_path=path)

    def requests(self) -> tuple[str | None, list[str]]:
        ongoing = None
        snapshots = []
        for key, attrs in self.resources(f"/v1/apps/{_APP}/analyticsReportRequests"):
            if attrs.get("accessType") == "ONE_TIME_SNAPSHOT":
                snapshots.append(key)
                continue
            stopped = attrs.get("stoppedDueToInactivity", False)
            if attrs.get("accessType") != "ONGOING" or not isinstance(stopped, bool):
                raise AppleReportError("invalid_report")
            if not stopped:
                ongoing = key
        return ongoing, snapshots

    def reports(self, create_ongoing: bool) -> dict[str, list[tuple[str, bool]]]:
        ongoing, snapshots = self.requests()
        if not ongoing and create_ongoing:
            self._read(httpx.URL(_API + _REQUESTS), create=True)
        reports: dict[str, list[tuple[str, bool]]] = {_STANDARD: [], _DETAILED: []}
        for request in snapshots + ([ongoing] if ongoing else []):
            for key, attrs in self.resources(f"{_REQUESTS}/{request}/reports"):
                name = attrs.get("name")
                if isinstance(name, str) and name in _REPORT_TYPES:
                    reports[_REPORT_TYPES[name]].append((key, request != ongoing))
        return reports

    def totals(
        self, reports: list[tuple[str, bool]], since: date, until: date, *, landing: bool,
    ) -> dict[date, int]:
        snapshot = None
        instances = []
        for report, one_time in reports:
            path = f"/v1/analyticsReports/{report}/instances"
            for key, attrs in self.resources(path, granularity="DAILY"):
                if attrs.get("granularity") != "DAILY":
                    continue
                processed = _date(attrs.get("processingDate"))
                if processed < since:
                    continue
                if one_time:
                    if processed <= until and (not snapshot or processed > snapshot[0]):
                        snapshot = (processed, key)
                else:
                    # Corrections processed after until can still cover requested dates.
                    instances.append((processed, key))

        # An existing snapshot is a baseline, never a reason to request a new one.
        if snapshot:
            instances = [snapshot] + [item for item in instances if item[0] > snapshot[0]]
        result: dict[date, int] = {}
        for _, key in sorted(instances):
            batch: dict[date, int | None] = {}
            hidden: set[date] = set()
            for _, segment in self.resources(f"/v1/analyticsReportInstances/{key}/segments"):
                data = self._read(_url(segment.get("url")), download=True)
                if segment.get("sizeInBytes", len(data)) != len(data):
                    raise AppleReportError("invalid_report")
                # Apple's segment checksum is a file integrity check. The service
                # itself is authenticated by TLS and the restricted host list.
                checksum = segment.get("checksum")
                if checksum is not None and (
                    not isinstance(checksum, str)
                    or hashlib.md5(data, usedforsecurity=False).hexdigest() != checksum.lower()
                ):
                    raise AppleReportError("invalid_report")
                _add_segment(data, since, until, landing, batch, hidden)
            # Sum all segments of this instance, then replace entire event dates.
            # A correction can also remove the only matching campaign row.
            for day, count in batch.items():
                if count is None or day in hidden:
                    result.pop(day, None)
                else:
                    result[day] = count
        return result


def _date(value: str) -> date:
    try:
        return date.fromisoformat(value)
    except (ValueError, TypeError):
        raise AppleReportError("invalid_report") from None


def _add_segment(
    data: bytes, since: date, until: date, landing: bool,
    batch: dict[date, int | None], hidden: set[date],
) -> None:
    try:
        with gzip.GzipFile(fileobj=io.BytesIO(data)) as file:
            raw = file.read(_MAX_EXPANDED + 1)
        if len(raw) > _MAX_EXPANDED:
            raise AppleReportError("invalid_report")
        rows = csv.reader(io.TextIOWrapper(io.BytesIO(raw), encoding="utf-8-sig", newline=""),
                          delimiter="\t", strict=True)
        header = [" ".join(col.split()) for col in next(rows, [])]
        fields = ["Date", "App Apple Identifier", "Download Type", "Counts"]
        if landing:
            fields.append("Campaign")
        if any(header.count(field) != 1 for field in fields):
            raise AppleReportError("invalid_report")
        day_i, app_i, type_i, count_i = [header.index(field) for field in fields[:4]]
        campaign_i = header.index("Campaign") if landing else None
        for row in rows:
            if not row:
                continue
            if len(row) != len(header):
                raise AppleReportError("invalid_report")
            if row[app_i] != _APP:
                continue
            day = _date(row[day_i])
            if not since <= day <= until:
                continue
            batch.setdefault(day, None)
            if " ".join(row[type_i].casefold().split()) != "first-time download":
                continue
            if campaign_i is not None and row[campaign_i] != _CAMPAIGN:
                continue
            value = row[count_i].strip()
            if value.casefold() in {"", "-", "—", "*", "n/a", "suppressed"} or re.fullmatch(r"<\s*\d+", value):
                hidden.add(day)
            elif re.fullmatch(r"[0-9]{1,12}", value):
                batch[day] = (batch[day] or 0) + int(value)
            else:
                raise AppleReportError("invalid_report")
    except (OSError, EOFError, zlib.error, UnicodeError, csv.Error):
        raise AppleReportError("invalid_report") from None


def apple_request_exists(*, key_id: str, issuer_id: str, private_key: str) -> bool:
    """Read-only. Raise AppleReportError on failure instead of returning a false negative."""
    token = _token(key_id, issuer_id, private_key)
    with httpx.HTTPTransport() as transport:
        return _Reports(transport, token).requests()[0] is not None


def fetch_apple(
    since: date, until: date, *, key_id: str, issuer_id: str, private_key: str,
    create_ongoing: bool = False,
) -> StoreResult:
    """Read existing reports only unless ONGOING creation is explicitly enabled."""
    from app.services.store_reports import StoreResult

    overall: dict[date, int] = {}
    landing: dict[date, int] = {}
    try:
        token = _token(key_id, issuer_id, private_key)
        with httpx.HTTPTransport() as transport:
            api = _Reports(transport, token)
            reports = api.reports(create_ongoing)
            overall = api.totals(reports[_STANDARD], since, until, landing=False)
            landing = api.totals(reports[_DETAILED], since, until, landing=True)
    except AppleReportError as exc:
        status = "partial" if overall or landing else "pending" if exc.reason == "pending" else "error"
        return StoreResult(overall, landing, status, exc.reason)
    if overall and landing:
        return StoreResult(overall, landing, "ok")
    return StoreResult(overall, landing, "partial" if overall or landing else "pending", "pending")
