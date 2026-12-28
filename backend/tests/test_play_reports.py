"""Synthetic Play Console exports and store credential boundary tests."""
import json
from datetime import date
from unittest.mock import Mock

import httpx
import pytest

from app.services import play_reports as play, store_reports as stores

DAY = date(2026, 12, 1)
LAST = date(2026, 12, 31)
BUCKET = "pubsite_prod_1234"
ACCOUNT = {
    "client_email": "reports@test.iam.gserviceaccount.com", "type": "service_account",
    "token_uri": "https://oauth2.googleapis.com/token",
}
HEADER = "Date,Package Name,Country,Daily Device Installs,Daily User Installs,Total User Installs\n"
ROWS = "2026-12-01,andozaai.com,UZ,7,3,21\n2026-12-01,andozaai.com,US,6,1,55\n"
CAMPAIGN = (
    "Date,Package name,Traffic source,Search term,UTM source,UTM campaign,"
    "Store listing acquisitions,Store listing visitors,Store listing conversion rate\n"
    '2026-12-01,andozaai.com,Referral,"a,b",andozaai.uz,andoza_landing,2,90,2%\n'
    '2026-12-01,andozaai.com,Referral,"a\nb",Other,andoza_landing,1,30,3%\n'
    "2026-12-01,andozaai.com,Referral,,wrong,andoza_landing,11,90,2%\n"
    "2026-12-01,andozaai.com,Referral,,andozaai.uz,another,28,54,5%\n"
)


@pytest.mark.parametrize("encoding", ["utf-8-sig", "utf-16", "utf-16-le", "utf-8"])
def test_daily_user_not_device_or_cumulative(encoding):
    csv = HEADER + ROWS + "2026-12-03,andozaai.com,UZ,9,0,12\n2026-12-02,other.com,UZ,8,6,42\n"
    assert play._parse(csv.encode(encoding), "202612", DAY, LAST, False) == {DAY: 4, date(2026, 12, 3): 0}
    assert play._parse(CAMPAIGN.encode(encoding), "202612", DAY, LAST, True) == {DAY: 3}


def test_missing_data_does_not_turn_into_zero_or_undercount():
    csv = HEADER + ROWS + "2026-12-01,andozaai.com,CA,0,<5,12\n"
    assert play._parse(csv.encode(), "202612", DAY, LAST, False) == {}
    assert play._parse(CAMPAIGN.replace("andoza_landing", "none").encode(), "202612", DAY, LAST, True) == {}


@pytest.mark.parametrize("data", [
    b"", b"\xff\xfe\xff", (HEADER + ROWS * 2).encode(), (HEADER + ROWS + "short\n").encode(),
    (HEADER + ROWS.replace(",3,", ",-1,")).encode(), (HEADER + ROWS.replace("-12-", "-11-")).encode(),
    (HEADER + ROWS.replace("-01", "-32")).encode(), (HEADER + HEADER).encode(),
    (HEADER.replace("Daily User Installs", "Daily Device Installs") + ROWS).encode(),
])
def test_reject_bad_rows_or_wrong_measure(data):
    with pytest.raises(play.PlayReportError, match="invalid_report"):
        play._parse(data, "202612", DAY, LAST, False)


def test_fetch_across_year_boundary_and_oauth_scope(monkeypatch, tmp_path):
    cred = Mock(token="mock-oauth")
    factory = Mock(return_value=cred)
    monkeypatch.setattr(play.Credentials, "from_service_account_info", factory)
    calls = []

    def handle(request):
        assert request.url.host == "storage.googleapis.com" and request.url.params["alt"] == "media"
        assert request.headers["authorization"] == "Bearer mock-oauth"
        campaign = "store_performance" in request.url.path
        path = request.url.raw_path.decode()
        assert "%2F" in path
        assert path.endswith("_traffic_source.csv?alt=media" if campaign else "_country.csv?alt=media")
        calls.append(path)
        if "202701" in path:
            return httpx.Response(404)
        assert "andozaai.com_202612" in path
        return httpx.Response(200, content=(CAMPAIGN if campaign else HEADER + ROWS).encode("utf-16"))

    cls = httpx.Client
    monkeypatch.setattr(play.httpx, "Client", lambda **kw: cls(transport=httpx.MockTransport(handle), **kw))
    path = tmp_path / "credentials"
    monkeypatch.setattr(stores.settings, "PLAY_REPORTS_FILE", str(path))
    path.write_text(json.dumps({"service_account": ACCOUNT, "bucket": BUCKET}))
    assert stores.fetch_store("android", DAY, date(2027, 1, 2)) == stores.StoreResult({DAY: 4}, {DAY: 3}, "ok")
    factory.assert_called_once_with(ACCOUNT, scopes=["https://www.googleapis.com/auth/devstorage.read_only"])
    cred.refresh.assert_called_once()
    assert len(calls) == 4


@pytest.mark.parametrize(("status","reason"), [
    (403, "access"), (401, "access"), (404, "pending"), (302, "unavailable"), (503, "unavailable"),
])
def test_gcs_failures(monkeypatch, status, reason):
    with httpx.Client(transport=httpx.MockTransport(lambda req: httpx.Response(status))) as client:
        with pytest.raises(play.PlayReportError, match=reason):
            play._read(client, BUCKET, "202612", False)
    monkeypatch.setattr(play, "_token", lambda *args: "mock")
    read = Mock(side_effect=[(HEADER + ROWS).encode(), play.PlayReportError(reason)])
    monkeypatch.setattr(play, "_read", read)
    assert play.fetch_play(DAY, LAST, bucket=BUCKET, account=ACCOUNT) == stores.StoreResult({DAY: 4}, {}, "partial", reason)


def test_storage_destination_and_token_uri_locked():
    for bucket, account in [(BUCKET + "/invalid", ACCOUNT), (BUCKET, {**ACCOUNT, "token_uri": "https://invalid"})]:
        assert play.fetch_play(DAY, LAST, bucket=bucket, account=account) == stores.StoreResult({}, {}, "error", "access")


def test_config_read_on_each_check_and_no_exceptions_leak(tmp_path, monkeypatch):
    secret = tmp_path / "secret.json"
    monkeypatch.setattr(stores.settings, "APPLE_REPORTS_FILE", str(secret))
    assert stores.fetch_store("ios", DAY, LAST).status == "unconfigured"
    for data in ["{", "[]", "{}", "x" * 65537]:
        secret.write_text(data)
        assert stores.fetch_store("ios", DAY, LAST).reason == "access"
    secret.write_text(json.dumps(dict(key_id="key", issuer_id="issuer", private_key="nonsecret")))
    fetch = Mock(side_effect=RuntimeError("sensitive"))
    monkeypatch.setattr("app.services.apple_reports.fetch_apple", fetch)
    assert stores.fetch_store("ios", DAY, LAST) == stores.StoreResult({}, {}, "error", "unavailable")
    fetch.assert_called_once_with(DAY, LAST, key_id="key", issuer_id="issuer", private_key="nonsecret")
