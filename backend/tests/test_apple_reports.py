"""Synthetic App Store Connect traffic only. No network, account, or live token."""
import gzip
import json
import logging
from datetime import date

import httpx
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from jose import jwt

from app.services import apple_reports as apple
from app.services.store_reports import StoreResult

API = "https://api.appstoreconnect.apple.com"
ASSETS = "https://asp-us-west-2.s3.us-west-2.amazonaws.com/reports/"
APP = "6833439406"
REQUESTS = f"/v1/apps/{APP}/analyticsReportRequests"
START = date(2026, 12, 22)
END = date(2026, 12, 25)
CREDS = {"key_id": "test-key", "issuer_id": "test-issuer", "private_key": "mock-key"}


def row(key, **attrs):
    return {"id": key, "attributes": attrs}


def page(*rows, next_url=None):
    return httpx.Response(200, json={"data": rows, "links": {"next": next_url}})


def segment(*rows, detailed=False):
    header = "Date\tApp Apple Identifier\tDownload Type\tCounts"
    if detailed:
        header += "\tCampaign"
    return gzip.compress(("\ufeff" + header + "\r\n" + "\r\n".join(rows) + "\r\n").encode())


@pytest.fixture
def network(monkeypatch):
    def install(handler):
        monkeypatch.setattr(apple.httpx, "HTTPTransport", lambda: httpx.MockTransport(handler))

    monkeypatch.setattr(apple.jwt, "encode", lambda *args, **kwargs: "mock-secret-token")
    return install


def test_signed_token_uses_team_key_and_short_lifetime():
    key = ec.generate_private_key(ec.SECP256R1())
    pem = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                            serialization.NoEncryption()).decode()
    token = apple._token("test-key", "test-issuer", pem.replace("\n", "\\n"))
    assert jwt.get_unverified_header(token) == {"typ": "JWT", "kid": "test-key", "alg": "ES256"}
    claims = jwt.decode(token, key.public_key(), algorithms=["ES256"], audience="appstoreconnect-v1",
                        issuer="test-issuer")
    assert 0 < claims["exp"] - claims["iat"] <= 1200


def test_invalid_key_is_sanitized():
    assert apple.fetch_apple(START, END, **CREDS) == StoreResult({}, {}, "error", "access")


def test_default_is_read_only_and_creation_requires_missing_active_request(network):
    posted = []

    def handler(req):
        if req.url.path == REQUESTS:
            assert req.method == "GET"
            return page(row("stopped", accessType="ONGOING", stoppedDueToInactivity=True))
        assert req.method == "POST"
        assert req.url.path == "/v1/analyticsReportRequests"
        posted.append(json.loads(req.content))
        return httpx.Response(201, json={"data": {"id": "request"}})

    network(handler)
    assert not apple.apple_request_exists(**CREDS)
    pending = StoreResult({}, {}, "pending", "pending")
    assert apple.fetch_apple(START, END, **CREDS) == pending
    assert not posted
    assert apple.fetch_apple(START, END, create_ongoing=True, **CREDS) == pending
    assert posted == [{"data": {
        "type": "analyticsReportRequests", "attributes": {"accessType": "ONGOING"},
        "relationships": {"app": {"data": {"type": "apps", "id": APP}}},
    }}]


def test_pagination_snapshot_corrections_and_exact_campaign(network, caplog):
    caplog.set_level(logging.INFO)
    payloads = {
        "base": segment(
            f"2026-12-22\t{APP}\tFirst-time download\t4",
            f"2026-12-23\t{APP}\tFirst-time Download\t7",
            f"2026-12-22\t{APP}\tRestore\t400",
            f"2026-12-19\t{APP}\tFirst-time Download\t300",
            f"2026-12-22\t{APP}1\tFirst-time Download\t200",
        ),
        "a": segment(f"2026-12-23\t{APP}\tFirst-time Download\t2"),
        "b": segment(
            f"2026-12-23\t{APP}\tFirst-Time Download\t3",
            f"2026-12-24\t{APP}\tManual update\t300",
            f"2026-12-24\t{APP}\tRedownload\t50",
            f"2026-12-24\t{APP}\tAuto-update\t80",
            f"2026-12-26\t{APP}\tFirst-time Download\t250",
        ),
        "campaign": segment(
            f"2026-12-22\t{APP}\tFirst-time Download\t2\tandoza_landing",
            f"2026-12-22\t{APP}\tFirst-time Download\t9\tandoza_landing_test",
            f"2026-12-22\t{APP}2\tFirst-time Download\t4\tandoza_landing",
            f"2026-12-23\t{APP}\tFirst-time Download\t3\tandoza_landing",
            detailed=True,
        ),
        "suppressed": segment(
            f"2026-12-23\t{APP}\tFirst-time Download\t<5\tandoza_landing",
            f"2026-12-24\t{APP}\tFirst-time Download\t2\t",
            f"2026-12-24\t{APP}\tRedownload\t5\tandoza_landing",
            detailed=True,
        ),
    }
    downloaded = []

    def part(name):
        return row(name, url=ASSETS + name + "?sig=mock-secret-url", sizeInBytes=len(payloads[name]))

    def handler(req):
        assert req.method == "GET"
        path = req.url.path
        following = "cursor" in req.url.params
        more = API + path + "?cursor=next"
        if req.url.host != "api.appstoreconnect.apple.com":
            assert "Authorization" not in req.headers
            name = path.split("/")[-1]
            downloaded.append(name)
            return httpx.Response(200, stream=httpx.ByteStream(payloads[name]))
        assert req.headers["Authorization"] == "Bearer mock-secret-token"
        if path == REQUESTS:
            if following:
                return page(row("on", accessType="ONGOING", stoppedDueToInactivity=False))
            return page(row("snap", accessType="ONE_TIME_SNAPSHOT"), next_url=more)
        if path.endswith("/reports"):
            family = path.split("/")[-2]
            if following:
                return page(row(family + "-details", name="App Downloads Detailed"))
            return page(row(family + "-std", name="App Downloads Standard"),
                        row("other", name="App Installations and Deletions"), next_url=more)
        if path.endswith("/instances"):
            if not following:
                assert req.url.params.get("filter[granularity]") == "DAILY"
            family, kind = path.split("/")[-2].split("-")
            if family == "snap":
                return page(
                    row("base" if kind == "std" else "campaign", processingDate="2026-12-24", granularity="DAILY"),
                    row("older", processingDate="2026-12-23", granularity="DAILY"),
                )
            if following:
                return page(row("new" if kind == "std" else "suppressed", processingDate="2026-12-26",
                                granularity="DAILY"))
            return page(row("weekly", processingDate="2026-12-24", granularity="WEEKLY"),
                        row("old", processingDate="2026-12-21", granularity="DAILY"), next_url=more)
        assert path.endswith("/segments")
        instance = path.split("/")[-2]
        if instance == "new":
            return page(part("a"), part("b")) if following else page(part("a"), next_url=more)
        return page(part(instance))

    network(handler)
    assert apple.apple_request_exists(**CREDS)
    assert not downloaded
    result = apple.fetch_apple(START, END, create_ongoing=True, **CREDS)
    assert result == StoreResult({START: 4, date(2026, 12, 23): 5}, {START: 2}, "ok")
    assert sorted(downloaded) == sorted(payloads)
    assert "mock-secret" not in caplog.text


@pytest.mark.parametrize(("status", "reason"), [(401, "access"), (403, "access"), (429, "unavailable"),
                                                 (500, "unavailable"), (302, "unavailable")])
def test_access_and_transport_errors_are_safe(network, status, reason):
    network(lambda req: httpx.Response(status, text="private server details"))
    with pytest.raises(apple.AppleReportError) as raised:
        apple.apple_request_exists(**CREDS)
    assert str(raised.value) == reason
    assert apple.fetch_apple(START, END, **CREDS) == StoreResult({}, {}, "error", reason)


@pytest.mark.parametrize("url", [
    "http://reports.apple.com/reports/a.gz",
    "https://reports.apple.com@attacker.example/a.gz",
    "https://reports.apple.com.attacker.example/a.gz",
    "https://user@reports.apple.com/a.gz",
    "https://reports.apple.com:8080/a.gz",
    "https://asp-us-west-2.s3.us-west-2.amazonaws.com.attacker.example/reports/x",
    "https://random-bucket.s3.us-west-2.amazonaws.com/reports/x",
    "https://127.0.0.1/reports/a.gz",
])
def test_untrusted_download_urls_are_rejected(url):
    with pytest.raises(apple.AppleReportError, match="invalid_report"):
        apple._url(url)


@pytest.mark.parametrize("next_url", [
    "https://external.example" + REQUESTS, API + "/v1/other", API + REQUESTS + "?limit=200",
])
def test_broken_pagination_never_posts_or_forwards_auth(network, next_url):
    calls = []

    def handler(req):
        calls.append(req.url)
        assert len(calls) == 1
        return page(next_url=next_url)

    network(handler)
    result = apple.fetch_apple(START, END, create_ongoing=True, **CREDS)
    assert result == StoreResult({}, {}, "error", "invalid_report")


@pytest.mark.parametrize("bad", [b"broken", gzip.compress(b"wrong header"), gzip.compress(b"A" * 500)])
def test_corrupt_or_expanding_gzip_fails_closed(monkeypatch, bad):
    monkeypatch.setattr(apple, "_MAX_EXPANDED", 256)
    with pytest.raises(apple.AppleReportError, match="invalid_report"):
        apple._add_segment(bad, START, END, False, {}, set())


@pytest.mark.parametrize("mode", ["suppressed", "bad_digest", "bad_size", "expired_url", "redirect"])
def test_existing_snapshot_and_no_campaign_data(network, mode):
    import hashlib

    def handler(req):
        assert req.method == "GET"
        path = req.url.path
        if path == REQUESTS:
            return page(row("past", accessType="ONE_TIME_SNAPSHOT"), row("current", accessType="ONGOING"))
        if path == "/v1/analyticsReportRequests/current/reports":
            return page()
        if path.endswith("/reports"):
            return page(row("std", name="App Downloads Standard"), row("det", name="App Downloads Detailed"))
        if path.endswith("/instances"):
            return page(row(path.split("/")[-2], granularity="DAILY", processingDate="2026-12-24"))
        key = path.split("/")[-2] if path.endswith("/segments") else path.split("/")[-1]
        detailed = key == "det"
        body = (segment(f"2026-12-22\t{APP}\tRedownload\t2\tandoza_landing", detailed=True)
                if detailed else segment(f"2026-12-22\t{APP}\tFirst-time download\t33"))
        if path.endswith("/segments"):
            digest = hashlib.md5(body, usedforsecurity=False).hexdigest()
            return page(row(key, url=ASSETS + key,
                            checksum="0" * 32 if detailed and mode == "bad_digest" else digest,
                            sizeInBytes=0 if detailed and mode == "bad_size" else len(body)))
        assert req.url.host == "asp-us-west-2.s3.us-west-2.amazonaws.com"
        assert "Authorization" not in req.headers
        if detailed and mode == "expired_url":
            return httpx.Response(403, text="URL expired")
        if detailed and mode == "redirect":
            return httpx.Response(302, headers={"Location": "https://attacker.example/"})
        return httpx.Response(200, content=body)

    network(handler)
    reason = {"expired_url": "unavailable", "redirect": "unavailable", "suppressed": "pending"}.get(
        mode, "invalid_report")
    assert apple.fetch_apple(START, END, **CREDS) == StoreResult({START: 33}, {}, "partial", reason)


def test_store_timeout_never_exposes_urls_or_credentials(network):
    def timeout(req):
        raise httpx.ReadTimeout("https://example.com/?token=secret", request=req)

    network(timeout)
    assert apple.fetch_apple(START, END, **CREDS) == StoreResult({}, {}, "error", "unavailable")
