"""Request log (spec 2026-12-05-sorovlar-jurnali-design): the middleware, the
writer, the admin endpoints and the retention task."""
from __future__ import annotations

import json
import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient
from sqlalchemy.dialects import postgresql

import celery_app
from app.core import request_log
from app.core.security import create_access_token
from app.main import app
from app.tasks import maintenance
from tests.test_order_cancellation import _Result, _as, _user


@pytest.fixture(autouse=True)
def empty_queue():
    request_log.drain(10**6)
    yield
    request_log.drain(10**6)


def _rows():
    return request_log.drain(10**6)


# ── middleware ───────────────────────────────────────────────────────────────

def _mini_app() -> FastAPI:
    mini = FastAPI()
    mini.add_middleware(request_log.RequestLogMiddleware)

    @mini.post("/api/v1/things/{thing_id}")
    async def thing(thing_id: str, request: Request):
        await request.body()
        request.state.log_user_id = uuid.UUID(int=7)
        return {"ok": thing_id}

    @mini.get("/api/v1/public")
    async def public():
        return {"ok": True}

    @mini.get("/api/v1/boom")
    async def boom():
        raise RuntimeError("no row for ali@example.com phone +998 90 123 45 67")

    @mini.get("/health")
    async def health():
        return {"ok": True}

    @mini.get("/api/v1/admin/request-logs")
    async def own():
        return {}

    return mini


@pytest.fixture
def mini():
    return TestClient(_mini_app(), raise_server_exceptions=False)


def test_records_the_route_template_status_duration_and_user(mini):
    r = mini.post("/api/v1/things/abc-123", json={"x": 1})
    assert r.status_code == 200
    rid = r.headers["x-request-id"]
    [row] = _rows()
    assert row["route"] == "/api/v1/things/{thing_id}"
    assert row["method"] == "POST"
    assert row["status"] == 200
    assert row["duration_ms"] >= 0
    assert row["user_id"] == uuid.UUID(int=7)
    assert row["request_id"] == rid and len(rid) == 32
    assert row["response_bytes"] == len(r.content)
    assert row["error_type"] is None


def test_keeps_no_body_query_token_cookie_phone_or_email(mini):
    token = create_access_token(str(uuid.uuid4()))
    secrets = ["+998901234567", "ali@example.com", "hunter2", token, "cookie-secret", "abc-123"]
    mini.post(
        "/api/v1/things/abc-123?phone=%2B998901234567&email=ali@example.com",
        json={"password": "hunter2", "phone": "+998901234567"},
        headers={"Authorization": f"Bearer {token}", "Cookie": "session=cookie-secret"},
    )
    [row] = _rows()
    dumped = json.dumps(row, default=str)
    for secret in secrets:
        assert secret not in dumped
    assert row["ip_hash"] is None or len(row["ip_hash"]) == 16


def test_a_public_route_takes_the_user_from_a_valid_token(mini):
    uid = uuid.uuid4()
    mini.get("/api/v1/public", headers={"Authorization": f"Bearer {create_access_token(str(uid))}"})
    mini.get("/api/v1/public", headers={"Authorization": "Bearer not-a-token"})
    first, second = _rows()
    assert first["user_id"] == uid
    assert second["user_id"] is None


def test_an_exception_is_a_500_with_its_type_and_a_scrubbed_message(mini):
    assert mini.get("/api/v1/boom").status_code == 500
    [row] = _rows()
    assert row["status"] == 500
    assert row["error_type"] == "RuntimeError"
    assert "ali@example.com" not in row["error_message"]
    assert "123 45 67" not in row["error_message"]
    assert row["error_message"].startswith("no row for")


def test_skips_health_preflight_unknown_prefixes_and_its_own_page(mini):
    mini.get("/health")
    mini.options("/api/v1/public", headers={"Origin": "https://x", "Access-Control-Request-Method": "GET"})
    mini.get("/api/v1/admin/request-logs")
    assert _rows() == []


def test_an_unknown_path_is_unmatched_not_the_raw_path(mini):
    assert mini.get("/api/v1/nope/998901234567").status_code == 404
    [row] = _rows()
    assert row["route"] == "<unmatched>"
    assert row["status"] == 404


def test_a_clean_request_id_from_the_client_is_kept(mini):
    r = mini.get("/api/v1/public", headers={"X-Request-ID": "abcdef12-3456"})
    assert r.headers["x-request-id"] == "abcdef123456"
    r = mini.get("/api/v1/public", headers={"X-Request-ID": "<script>"})
    assert len(r.headers["x-request-id"]) == 32


def test_the_real_app_logs_api_requests():
    assert TestClient(app).get("/api/v1/admin/orders").status_code == 401
    assert TestClient(app).get(f"/api/v1/apartments/{uuid.uuid4()}").status_code == 401
    first, second = _rows()
    assert (first["route"], first["status"]) == ("/api/v1/admin/orders", 401)
    assert second["route"] == "/api/v1/apartments/{apartment_id}"


@pytest.mark.parametrize("ua,ct,expected", [
    ("Dart/3.5 (dart:io)", "", ("mobile", "Dart 3.5")),
    ("anything", "mobile", ("mobile", "Flutter")),
    ("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1", "", ("web", "Safari·iOS")),
    ("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36", "", ("web", "Chrome·Android")),
    ("Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/120.0 Safari/537.36 Edg/120.0", "", ("web", "Edge·Windows")),
    ("Mozilla/5.0 (compatible; Googlebot/2.1)", "", ("bot", "Mozilla")),
    ("curl/8.0", "", ("bot", "curl")),
    ("", "", ("other", None)),
])
def test_classify_client(ua, ct, expected):
    assert request_log.classify_client(ua, ct) == expected


def test_the_app_headers_split_ios_and_android(mini):
    mini.get("/api/v1/public", headers={
        "User-Agent": "Dart/3.13 (dart:io)", "X-Client-Type": "mobile",
        "X-Client-Platform": "iOS", "X-App-Version": "1.0.5+38",
    })
    mini.get("/api/v1/public", headers={"User-Agent": "Dart/3.13 (dart:io)", "X-Client-Platform": "android", "X-App-Version": "1.0.5+38"})
    ios, android = _rows()
    assert (ios["platform"], ios["client"], ios["app_version"]) == ("ios", "iOS · 1.0.5+38", "1.0.5+38")
    assert (android["platform"], android["client"]) == ("android", "Android · 1.0.5+38")


def test_an_older_app_without_the_headers_keeps_the_dart_tag(mini):
    mini.get("/api/v1/public", headers={"User-Agent": "Dart/3.13 (dart:io)", "X-Client-Type": "mobile"})
    [row] = _rows()
    assert (row["platform"], row["client"], row["app_version"]) == ("mobile", "Dart 3.13", None)


def test_unknown_or_dirty_app_headers_are_dropped(mini):
    mini.get("/api/v1/public", headers={
        "User-Agent": "Dart/3.13 (dart:io)", "X-Client-Platform": "windows<script>", "X-App-Version": "1.0; drop table",
    })
    mini.get("/api/v1/public", headers={"User-Agent": "Dart/3.13 (dart:io)", "X-Client-Platform": "ios", "X-App-Version": "9" * 40})
    unknown, long_version = _rows()
    assert (unknown["platform"], unknown["client"], unknown["app_version"]) == ("mobile", "Dart 3.13", None)
    assert (long_version["platform"], long_version["client"], long_version["app_version"]) == ("ios", "iOS", None)


@pytest.mark.parametrize("raw,version,expected", [
    ("ios", "1.0.5+38", ("ios", "iOS · 1.0.5+38")),
    (" Android ", "", ("android", "Android")),
    ("", "1.0.5", None),
    ("ipados", "1.0", None),
])
def test_mobile_platform(raw, version, expected):
    assert request_log.mobile_platform(raw, version) == expected


def test_scrub_masks_tokens_emails_and_numbers():
    out = request_log.scrub("Bearer abc.def eyJhbGciOi.eyJzdWIi.sig a.b@c.uz tel 90-123-45-67 id 5")
    assert "abc.def" not in out and "eyJ" not in out and "a.b@c.uz" not in out and "123-45" not in out
    assert out.endswith("id 5")


def test_ip_hash_is_stable_within_a_day_and_changes_the_next():
    day = datetime(2026, 12, 5, tzinfo=timezone.utc)
    a = request_log.hash_ip("1.2.3.4", day)
    assert a == request_log.hash_ip("1.2.3.4", day) and len(a) == 16 and "1.2.3.4" not in a
    assert a != request_log.hash_ip("1.2.3.4", day + timedelta(days=1))


# ── writer ───────────────────────────────────────────────────────────────────

async def test_flush_writes_the_queue_in_batches_and_drops_a_failed_one():
    calls = []

    class _Session:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def execute(self, stmt, rows):
            calls.append(len(rows))
            if len(calls) == 2:
                raise RuntimeError("db down")

        async def commit(self):
            pass

    for i in range(1200):
        request_log.record({"i": i})
    written = await request_log.flush(session_factory=_Session)
    assert calls == [500, 500, 200]
    assert written == 700
    assert request_log.pending() == 0


def test_the_queue_is_bounded():
    for i in range(request_log._QUEUE_MAX + 5):
        request_log.record({"i": i})
    assert request_log.pending() == request_log._QUEUE_MAX
    assert request_log.drain(1)[0]["i"] == 5


# ── admin endpoints ──────────────────────────────────────────────────────────

@pytest.fixture
def client():
    yield TestClient(app)
    app.dependency_overrides.clear()


def _sql(db, i=0):
    return str(db.execute.call_args_list[i].args[0].compile(
        dialect=postgresql.dialect(), compile_kwargs={"literal_binds": True}))


@pytest.mark.parametrize("path", ["/api/v1/admin/request-logs", "/api/v1/admin/request-logs/summary"])
def test_non_admin_gets_403(client, path):
    _as(_user(is_admin=False))
    assert client.get(path).status_code == 403


def _log(**kw):
    base = dict(
        id=1, created_at=datetime(2026, 12, 5, tzinfo=timezone.utc), method="GET", route="/api/v1/x",
        status=200, duration_ms=12, user_id=None, request_id="a" * 32, response_bytes=10,
        platform="web", client="Chrome·macOS", app_version=None, ip_hash=None,
        error_type=None, error_message=None,
    )
    base.update(kw)
    return SimpleNamespace(**base)


def test_filters_reach_the_query(client):
    uid = uuid.uuid4()
    db = _as(_user(is_admin=True), _Result(many=[]))
    r = client.get(
        "/api/v1/admin/request-logs",
        params={
            "since": "2026-12-01T00:00:00Z", "until": "2026-12-02T00:00:00Z", "status_class": "5xx",
            "route": "/api/v1/rooms/{room_id}", "method": "PATCH", "user_id": str(uid),
            "min_ms": 1500, "page": 3, "per_page": 20,
        },
    )
    assert r.status_code == 200, r.text
    sql = _sql(db)
    assert "request_logs.created_at >= '2026-12-01" in sql
    assert "request_logs.created_at < '2026-12-02" in sql
    assert "request_logs.status >= 500" in sql and "request_logs.status < 600" in sql
    assert "request_logs.route = '/api/v1/rooms/{room_id}'" in sql
    assert "request_logs.method = 'PATCH'" in sql
    assert uid.hex in sql.replace("-", "")
    assert "request_logs.duration_ms >= 1500" in sql
    assert "LIMIT 21 OFFSET 40" in sql
    assert "ORDER BY request_logs.created_at DESC" in sql


def test_errors_only_and_exact_status(client):
    db = _as(_user(is_admin=True), _Result(many=[]))
    client.get("/api/v1/admin/request-logs?errors_only=true&status=404")
    sql = _sql(db)
    assert "request_logs.status >= 400" in sql and "request_logs.status = 404" in sql


def test_a_bad_status_class_is_422(client):
    _as(_user(is_admin=True))
    assert client.get("/api/v1/admin/request-logs?status_class=6xx").status_code == 422


def test_has_more_and_the_sentry_link(client, monkeypatch):
    monkeypatch.setattr(request_log.settings, "SENTRY_ISSUES_URL", "https://andoza.sentry.io/issues/")
    rows = [_log(id=3, status=500, error_type="KeyError"), _log(id=2), _log(id=1)]
    _as(_user(is_admin=True), _Result(many=rows))
    body = client.get("/api/v1/admin/request-logs?per_page=2").json()
    assert body["has_more"] is True
    assert [i["id"] for i in body["items"]] == [3, 2]
    assert body["items"][0]["sentry_url"] == f"https://andoza.sentry.io/issues/?query=request_id%3A{'a' * 32}"
    assert body["items"][1]["sentry_url"] is None


class _Rows:
    def __init__(self, one=None, all_=()):
        self._one, self._all = one, list(all_)

    def one(self):
        return self._one

    def all(self):
        return self._all


def test_summary_totals_and_routes(client):
    db = _as(
        _user(is_admin=True),
        _Rows(one=(120, 7, 3, 40.0, 900.4)),
        _Rows(all_=[("/api/v1/rooms/{room_id}", "GET", 80, 2, 2, 35.0, 400.0),
                    ("/api/v1/ai/design", "POST", 40, 5, 1, 2000.0, 8000.6)]),
    )
    r = client.get("/api/v1/admin/request-logs/summary?hours=24")
    assert r.status_code == 200, r.text
    body = r.json()
    assert (body["total"], body["errors_4xx"], body["errors_5xx"], body["p95_ms"]) == (120, 7, 3, 900)
    assert body["routes"][0]["error_rate"] == 2.5
    assert body["routes"][1]["p95_ms"] == 8001
    sql = _sql(db, 1)
    assert "percentile_cont(0.95) WITHIN GROUP (ORDER BY request_logs.duration_ms)" in sql
    assert "GROUP BY request_logs.route, request_logs.method" in sql


# ── retention ────────────────────────────────────────────────────────────────

def test_cleanup_deletes_rows_past_retention_in_batches():
    now = datetime(2026, 12, 20, tzinfo=timezone.utc)
    sql = str(maintenance.old_request_logs_delete(now - timedelta(days=14)).compile(
        dialect=postgresql.dialect(), compile_kwargs={"literal_binds": True}))
    assert "DELETE FROM request_logs WHERE request_logs.id IN" in sql
    assert "request_logs.created_at < '2026-12-06" in sql
    assert "LIMIT 10000" in sql


async def test_cleanup_runs_until_a_short_batch():
    counts = iter([10_000, 10_000, 42])
    cutoffs = []

    class _Session:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def execute(self, stmt):
            cutoffs.append(stmt)
            return SimpleNamespace(rowcount=next(counts))

        commit = AsyncMock()

    out = await maintenance.cleanup_request_logs_async(
        now=datetime(2026, 12, 20, tzinfo=timezone.utc), session_factory=_Session)
    assert out == {"deleted": 20_042}
    assert len(cutoffs) == 3


def test_beat_runs_the_cleanup_daily():
    entry = celery_app.app.conf.beat_schedule["cleanup-request-logs"]
    assert entry["task"] == "app.tasks.maintenance.cleanup_request_logs"
