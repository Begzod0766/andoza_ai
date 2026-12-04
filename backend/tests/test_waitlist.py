"""«Korobka smetasi» waitlist (spec 2026-12-04-smeta-navbat-design).

Contact normalisation is pure; the router tests stub the service layer (the
SQL itself runs in test_waitlist_pg.py against a real Postgres).
"""
from __future__ import annotations

import uuid
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi.testclient import TestClient
from structlog.testing import capture_logs

from app.api.v1.deps import get_current_active_user
from app.database import get_db
from app.main import app
from app.services.waitlist import (
    PRICES,
    InvalidContact,
    WaitlistStats,
    normalize_contact,
    normalize_source,
)

PHONE = "+998 90 000 00 00"  # obviously fake test number
PHONE_NORM = "+998900000000"


@pytest.fixture
def client():
    app.dependency_overrides[get_db] = lambda: AsyncMock()
    yield TestClient(app)
    app.dependency_overrides.clear()


def _admin(is_admin: bool = True):
    user = MagicMock()
    user.id = uuid.uuid4()
    user.is_active = True
    user.is_admin = is_admin
    return user


def _signup(**overrides) -> dict:
    body = {
        "contact_kind": "phone",
        "contact": PHONE,
        "visitor_id": str(uuid.uuid4()),
        "variant": "a",
        "utm_source": "zhk-chat",
        "language": "uz",
    }
    body.update(overrides)
    return body


# ---------------------------------------------------------------- normalise

class TestNormalizeContact:
    @pytest.mark.parametrize("raw", ["+998 90 000 00 00", "998900000000", "90 000-00-00", "(90) 000 00 00", "+998900000000"])
    def test_phone_forms_become_one(self, raw):
        assert normalize_contact("phone", raw) == PHONE_NORM

    @pytest.mark.parametrize("raw", ["", "12345", "+7 900 000 00 00", "+998 90 000 00 0", "abc"])
    def test_bad_phone(self, raw):
        with pytest.raises(InvalidContact):
            normalize_contact("phone", raw)

    @pytest.mark.parametrize("raw", ["@Test_User", "test_user", "https://t.me/test_user", "t.me/Test_User"])
    def test_telegram_forms_become_one(self, raw):
        assert normalize_contact("telegram", raw) == "@test_user"

    @pytest.mark.parametrize("raw", ["@ab", "@has space", "@" + "a" * 33, "@кирилл", ""])
    def test_bad_telegram(self, raw):
        with pytest.raises(InvalidContact):
            normalize_contact("telegram", raw)


class TestNormalizeSource:
    def test_keeps_simple_tags(self):
        assert normalize_source("ZHK-Chat") == "zhk-chat"
        assert normalize_source("diaspora_ru") == "diaspora_ru"

    @pytest.mark.parametrize("raw", [None, "", "  ", "<script>", "a" * 41])
    def test_drops_anything_else(self, raw):
        assert normalize_source(raw) is None


def test_prices():
    assert PRICES == {"a": 39000, "b": 59000}


# ------------------------------------------------------------------- visit

class TestVisit:
    def test_records_a_visit(self, client):
        vid = str(uuid.uuid4())
        with patch("app.routers.waitlist.record_visit", new=AsyncMock()) as rec:
            r = client.post("/api/v1/waitlist/visit", json={"visitor_id": vid, "variant": "b", "utm_source": "Diaspora", "language": "ru"})
        assert r.status_code == 204
        _, kwargs = rec.call_args
        assert kwargs == {"visitor_id": vid, "variant": "b", "utm_source": "diaspora", "language": "ru"}

    @pytest.mark.parametrize("body", [
        {"visitor_id": "not-a-uuid", "variant": "a", "language": "uz"},
        {"visitor_id": str(uuid.uuid4()), "variant": "c", "language": "uz"},
        {"visitor_id": str(uuid.uuid4()), "variant": "a", "language": "de"},
    ])
    def test_rejects_bad_input(self, client, body):
        with patch("app.routers.waitlist.record_visit", new=AsyncMock()) as rec:
            r = client.post("/api/v1/waitlist/visit", json=body)
        assert r.status_code == 422
        rec.assert_not_called()

    def test_rate_limited_per_ip(self, client):
        with patch("app.routers.waitlist.record_visit", new=AsyncMock()):
            codes = [
                client.post("/api/v1/waitlist/visit", json={"visitor_id": str(uuid.uuid4()), "variant": "a", "language": "uz"}).status_code
                for _ in range(61)
            ]
        assert codes[:60] == [204] * 60
        assert codes[60] == 429


# ------------------------------------------------------------------ signup

class TestSignup:
    def test_saves_normalised_contact(self, client):
        with patch("app.routers.waitlist.upsert_signup", new=AsyncMock(return_value=True)) as up:
            r = client.post("/api/v1/waitlist/signup", json=_signup(apartment_state="korobka", from_abroad=True))
        assert r.status_code == 201
        assert r.json() == {"ok": True}
        _, kw = up.call_args
        assert kw["contact"] == PHONE_NORM
        assert kw["contact_kind"] == "phone"
        assert kw["variant"] == "a"
        assert kw["utm_source"] == "zhk-chat"
        assert kw["apartment_state"] == "korobka"
        assert kw["from_abroad"] is True

    def test_repeat_answers_the_same(self, client):
        with patch("app.routers.waitlist.upsert_signup", new=AsyncMock(return_value=False)):
            r = client.post("/api/v1/waitlist/signup", json=_signup())
        assert r.status_code == 201
        assert r.json() == {"ok": True}

    def test_bad_phone_is_422(self, client):
        with patch("app.routers.waitlist.upsert_signup", new=AsyncMock()) as up:
            r = client.post("/api/v1/waitlist/signup", json=_signup(contact="123"))
        assert r.status_code == 422
        up.assert_not_called()

    def test_bad_apartment_state_is_422(self, client):
        with patch("app.routers.waitlist.upsert_signup", new=AsyncMock()) as up:
            r = client.post("/api/v1/waitlist/signup", json=_signup(apartment_state="villa"))
        assert r.status_code == 422
        up.assert_not_called()

    def test_honeypot_pretends_success_and_stores_nothing(self, client):
        with patch("app.routers.waitlist.upsert_signup", new=AsyncMock()) as up:
            r = client.post("/api/v1/waitlist/signup", json=_signup(website="http://spam.example"))
        assert r.status_code == 201
        up.assert_not_called()

    def test_rate_limited_per_ip(self, client):
        with patch("app.routers.waitlist.upsert_signup", new=AsyncMock(return_value=True)):
            codes = [client.post("/api/v1/waitlist/signup", json=_signup()).status_code for _ in range(6)]
        assert codes[:5] == [201] * 5
        assert codes[5] == 429

    def test_contact_never_reaches_the_log(self, client):
        with patch("app.routers.waitlist.upsert_signup", new=AsyncMock(return_value=True)), capture_logs() as logs:
            client.post("/api/v1/waitlist/signup", json=_signup())
            client.post("/api/v1/waitlist/signup", json=_signup(contact_kind="telegram", contact="@secret_handle"))
        assert logs, "a signup should log an anonymous event"
        dump = repr(logs)
        assert "900000000" not in dump
        assert "secret_handle" not in dump


# ------------------------------------------------------------------- admin

class TestAdmin:
    def test_stats_need_admin(self, client):
        app.dependency_overrides[get_current_active_user] = lambda: _admin(False)
        assert client.get("/api/v1/admin/waitlist/stats").status_code == 403
        assert client.get("/api/v1/admin/waitlist/signups").status_code == 403

    def test_stats_need_login(self, client):
        assert client.get("/api/v1/admin/waitlist/stats").status_code == 401

    def test_stats_shape(self, client):
        app.dependency_overrides[get_current_active_user] = lambda: _admin()
        stats = WaitlistStats(
            variants=[
                {"variant": "a", "price_uzs": 39000, "visits": 200, "signups": 20},
                {"variant": "b", "price_uzs": 59000, "visits": 0, "signups": 0},
            ],
            sources=[{"utm_source": "zhk-chat", "variant": "a", "visits": 50, "signups": 5}],
        )
        with patch("app.routers.waitlist.compute_stats", new=AsyncMock(return_value=stats)):
            r = client.get("/api/v1/admin/waitlist/stats")
        assert r.status_code == 200
        body = r.json()
        assert body["variants"][0] == {"variant": "a", "price_uzs": 39000, "visits": 200, "signups": 20, "rate": 10.0}
        assert body["variants"][1]["rate"] == 0.0
        assert body["sources"][0] == {"utm_source": "zhk-chat", "variant": "a", "visits": 50, "signups": 5, "rate": 10.0}
        assert body["total"] == {"visits": 200, "signups": 20, "rate": 10.0}
