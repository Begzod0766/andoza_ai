"""SMS password reset (design 2026-12-03 «SMS orqali parolni tiklash»).

- OTP codes are kept per purpose (login / link / reset), so a code sent for
  one cannot be used for another.
- `users.token_version` sits in every token as `tv`; a mismatch is a dead
  token, so a password reset ends the sessions on other devices.
- POST /auth/phone/link/request|confirm: a signed-in, registered user links
  a phone after proving it with a code.
- POST /auth/password/reset/request|confirm: a code to the linked phone sets
  a new password. The request never says whether the phone is known.
"""
from __future__ import annotations

import asyncio

import bcrypt
import pytest
from fastapi.testclient import TestClient
from jose import jwt

from app.core.cache import get_redis
from app.core.security import create_access_token, create_refresh_token
from app.core.sms import store_otp, verify_otp
from app.database import get_db
from app.main import app
from app.routers import auth as auth_router
from tests.test_guest_upgrade import NATIVE, _FakeDb, _user

PHONE = "+998901234567"
OTHER_PHONE = "+998907654321"
CODE = "123456"
RESET_MESSAGE_KEYS = {"message"}


def _hash(pw: str) -> str:
    return bcrypt.hashpw(pw.encode(), bcrypt.gensalt()).decode()


def _bearer(user) -> dict[str, str]:
    tok = create_access_token(str(user.id), token_version=user.token_version or 0)
    return {"Authorization": f"Bearer {tok}", **NATIVE}


@pytest.fixture
def sms(monkeypatch):
    """Every code is CODE; sent SMS are recorded instead of delivered."""
    sent: list[tuple[str, str]] = []

    async def _send(phone: str, code: str) -> bool:
        sent.append((phone, code))
        return True

    monkeypatch.setattr(auth_router, "generate_otp", lambda: CODE)
    monkeypatch.setattr(auth_router, "send_otp", _send)
    return sent


@pytest.fixture
def make_client():
    def _make(*users):
        db = _FakeDb(*users)
        app.dependency_overrides[get_db] = lambda: db
        return TestClient(app), db

    yield _make
    app.dependency_overrides.clear()


def _redis_run(coro_fn):
    async def _go():
        return await coro_fn(get_redis())

    return asyncio.run(_go())


# --------------------------------------------------------------------------
# OTP purposes
# --------------------------------------------------------------------------


def test_otp_codes_do_not_cross_purposes():
    async def _check(redis):
        await store_otp(PHONE, CODE, redis, purpose="reset")
        assert await verify_otp(PHONE, CODE, redis) is False  # login
        assert await verify_otp(PHONE, CODE, redis, purpose="link") is False
        assert await verify_otp(PHONE, CODE, redis, purpose="reset") is True
        # one use only
        assert await verify_otp(PHONE, CODE, redis, purpose="reset") is False

    _redis_run(_check)


def test_login_otp_keeps_its_old_key():
    # Codes already sent for SMS login keep working across the deploy.
    async def _check(redis):
        await store_otp(PHONE, CODE, redis)
        assert await redis.get(f"otp:{PHONE}") == CODE
        assert await verify_otp(PHONE, CODE, redis, purpose="reset") is False
        assert await verify_otp(PHONE, CODE, redis) is True

    _redis_run(_check)


# --------------------------------------------------------------------------
# token_version
# --------------------------------------------------------------------------


def test_tokens_carry_the_token_version():
    assert jwt.get_unverified_claims(create_access_token("x", token_version=3))["tv"] == 3
    assert jwt.get_unverified_claims(create_refresh_token("x", token_version=3))["tv"] == 3
    assert jwt.get_unverified_claims(create_access_token("x"))["tv"] == 0


def test_access_token_of_an_older_version_is_401(make_client):
    user = _user(username="ali", token_version=2)
    client, _ = make_client(user)
    old = create_access_token(str(user.id), token_version=1)
    assert client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {old}"}).status_code == 401
    assert client.get("/api/v1/auth/me", headers=_bearer(user)).status_code == 200


def test_tokens_without_tv_still_work_while_version_is_zero(make_client):
    # Tokens issued before this release have no `tv`: nobody is signed out.
    user = _user(username="ali", token_version=0)
    client, _ = make_client(user)
    legacy = jwt.encode(
        {"sub": str(user.id), "type": "access", "exp": 9999999999},
        auth_router.settings.SECRET_KEY,
        algorithm="HS256",
    )
    assert client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {legacy}"}).status_code == 200


def test_refresh_token_of_an_older_version_is_401(make_client):
    user = _user(username="ali", token_version=1)
    client, _ = make_client(user)
    stale = create_refresh_token(str(user.id), token_version=0)
    r = client.post("/api/v1/auth/refresh", cookies={"refresh_token": stale}, headers=NATIVE)
    assert r.status_code == 401
    fresh = create_refresh_token(str(user.id), token_version=1)
    client.cookies.clear()
    r = client.post("/api/v1/auth/refresh", cookies={"refresh_token": fresh}, headers=NATIVE)
    assert r.status_code == 200
    assert jwt.get_unverified_claims(r.json()["refresh_token"])["tv"] == 1


# --------------------------------------------------------------------------
# Linking a phone
# --------------------------------------------------------------------------

LINK_REQ = "/api/v1/auth/phone/link/request"
LINK_OK = "/api/v1/auth/phone/link/confirm"


def test_link_needs_a_signed_in_user(make_client, sms):
    client, _ = make_client()
    assert client.post(LINK_REQ, json={"phone": PHONE}).status_code == 401
    assert sms == []


def test_link_is_closed_to_guests(make_client, sms):
    guest = _user(is_guest=True)
    client, _ = make_client(guest)
    tok = create_access_token(str(guest.id), guest=True)
    r = client.post(LINK_REQ, json={"phone": PHONE}, headers={"Authorization": f"Bearer {tok}"})
    assert r.status_code == 403
    assert r.json()["detail"]["code"] == "registration_required"
    assert sms == []


def test_link_refuses_a_phone_of_another_account(make_client, sms):
    me = _user(username="ali")
    other = _user(username="vali", phone=PHONE)
    client, _ = make_client(me, other)
    r = client.post(LINK_REQ, json={"phone": PHONE}, headers=_bearer(me))
    assert r.status_code == 409
    assert sms == []


def test_link_round_trip_sets_the_phone(make_client, sms):
    me = _user(username="ali", password_hash=_hash("secret1"), token_version=0)
    client, _ = make_client(me)
    r = client.post(LINK_REQ, json={"phone": "998901234567"}, headers=_bearer(me))
    assert r.status_code == 200, r.text
    assert sms == [(PHONE, CODE)]

    r = client.post(LINK_OK, json={"phone": PHONE, "code": CODE}, headers=_bearer(me))
    assert r.status_code == 200, r.text
    assert r.json()["user"]["phone"] == PHONE
    assert me.phone == PHONE
    # A first phone does not sign other devices out.
    assert me.token_version == 0


def test_changing_the_phone_ends_other_sessions(make_client, sms):
    me = _user(username="ali", phone=OTHER_PHONE, token_version=0)
    client, _ = make_client(me)
    headers = _bearer(me)
    assert client.post(LINK_REQ, json={"phone": PHONE}, headers=headers).status_code == 200
    r = client.post(LINK_OK, json={"phone": PHONE, "code": CODE}, headers=headers)
    assert r.status_code == 200, r.text
    assert me.phone == PHONE and me.token_version == 1
    # This device carries on with the tokens the answer gave it.
    assert jwt.get_unverified_claims(r.json()["access_token"])["tv"] == 1
    client.cookies.clear()
    assert client.get("/api/v1/auth/me", headers=headers).status_code == 401


def test_link_code_belongs_to_the_user_who_asked(make_client, sms):
    a = _user(username="ali")
    b = _user(username="vali")
    client, _ = make_client(a, b)
    assert client.post(LINK_REQ, json={"phone": PHONE}, headers=_bearer(a)).status_code == 200
    r = client.post(LINK_OK, json={"phone": PHONE, "code": CODE}, headers=_bearer(b))
    assert r.status_code == 400
    assert b.phone is None


def test_link_confirm_wrong_code_then_lockout(make_client, sms):
    me = _user(username="ali")
    client, _ = make_client(me)
    headers = _bearer(me)
    client.post(LINK_REQ, json={"phone": PHONE}, headers=headers)
    for _ in range(5):
        r = client.post(LINK_OK, json={"phone": PHONE, "code": "000000"}, headers=headers)
        assert r.status_code == 400
    r = client.post(LINK_OK, json={"phone": PHONE, "code": CODE}, headers=headers)
    assert r.status_code == 429
    assert me.phone is None


def test_link_confirm_rechecks_the_phone_is_free(make_client, sms):
    me = _user(username="ali")
    client, db = make_client(me)
    headers = _bearer(me)
    client.post(LINK_REQ, json={"phone": PHONE}, headers=headers)
    db.users.append(_user(username="vali", phone=PHONE))  # taken meanwhile
    r = client.post(LINK_OK, json={"phone": PHONE, "code": CODE}, headers=headers)
    assert r.status_code == 409
    assert me.phone is None


# --------------------------------------------------------------------------
# Password reset
# --------------------------------------------------------------------------

RESET_REQ = "/api/v1/auth/password/reset/request"
RESET_OK = "/api/v1/auth/password/reset/confirm"


def _reset_request(client, phone=PHONE):
    r = client.post(RESET_REQ, json={"phone": phone}, headers=NATIVE)
    assert r.status_code == 200, r.text
    return r.json()


def test_reset_request_says_the_same_for_known_and_unknown_phones(make_client, sms):
    user = _user(username="ali", phone=PHONE, password_hash=_hash("secret1"))
    client, _ = make_client(user)
    known = _reset_request(client, PHONE)
    unknown = _reset_request(client, OTHER_PHONE)
    assert known == unknown
    assert set(known) == RESET_MESSAGE_KEYS
    assert sms == [(PHONE, CODE)]


def test_reset_sends_nothing_to_an_account_without_a_password(make_client, sms):
    # SMS-only account: nothing to reset.
    client, _ = make_client(_user(phone=PHONE, password_hash=None))
    _reset_request(client)
    assert sms == []


def test_reset_sends_nothing_to_an_inactive_account(make_client, sms):
    client, _ = make_client(_user(username="ali", phone=PHONE, password_hash=_hash("x" * 6), is_active=False))
    _reset_request(client)
    assert sms == []


def test_reset_request_has_a_daily_limit_per_phone(make_client, sms):
    client, _ = make_client()

    async def _fill(redis):
        await redis.set(f"password_reset_daily:{PHONE}", 5)

    _redis_run(_fill)
    r = client.post(RESET_REQ, json={"phone": PHONE}, headers=NATIVE)
    assert r.status_code == 429


def test_reset_request_shares_the_per_phone_sms_limit(make_client, sms):
    user = _user(username="ali", phone=PHONE, password_hash=_hash("secret1"))
    client, _ = make_client(user)
    for _ in range(3):
        _reset_request(client)
    r = client.post(RESET_REQ, json={"phone": PHONE}, headers=NATIVE)
    assert r.status_code == 429
    assert len(sms) == 3


def test_reset_confirm_sets_the_password_and_ends_other_sessions(make_client, sms):
    user = _user(username="ali", phone=PHONE, password_hash=_hash("oldpass1"), token_version=0)
    client, _ = make_client(user)
    old_refresh = create_refresh_token(str(user.id), token_version=0)
    _reset_request(client)

    r = client.post(RESET_OK, json={"phone": PHONE, "code": CODE, "new_password": "newpass1"}, headers=NATIVE)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["user"]["id"] == str(user.id)
    assert body["access_token"] and body["refresh_token"]
    assert jwt.get_unverified_claims(body["access_token"])["tv"] == 1
    assert bcrypt.checkpw(b"newpass1", user.password_hash.encode())
    assert user.token_version == 1

    client.cookies.clear()
    r = client.post("/api/v1/auth/refresh", cookies={"refresh_token": old_refresh}, headers=NATIVE)
    assert r.status_code == 401
    # and the new password signs in
    client.cookies.clear()
    r = client.post("/api/v1/auth/login", json={"username": "ali", "password": "newpass1"}, headers=NATIVE)
    assert r.status_code == 200


def test_reset_confirm_wrong_code_then_lockout(make_client, sms):
    user = _user(username="ali", phone=PHONE, password_hash=_hash("oldpass1"))
    old_hash = user.password_hash
    client, _ = make_client(user)
    _reset_request(client)
    for _ in range(5):
        r = client.post(RESET_OK, json={"phone": PHONE, "code": "000000", "new_password": "newpass1"})
        assert r.status_code == 400
    r = client.post(RESET_OK, json={"phone": PHONE, "code": CODE, "new_password": "newpass1"})
    assert r.status_code == 429
    assert user.password_hash == old_hash


def test_reset_confirm_validates_the_new_password(make_client, sms):
    client, _ = make_client(_user(username="ali", phone=PHONE, password_hash=_hash("oldpass1")))
    r = client.post(RESET_OK, json={"phone": PHONE, "code": CODE, "new_password": "12345"})
    assert r.status_code == 422


def test_reset_confirm_refuses_a_login_or_link_code(make_client, sms):
    user = _user(username="ali", phone=PHONE, password_hash=_hash("oldpass1"))
    old_hash = user.password_hash
    client, _ = make_client(user)

    async def _codes(redis):
        await store_otp(PHONE, CODE, redis)  # an SMS-login code
        await store_otp(PHONE, CODE, redis, purpose=f"link:{user.id}")

    _redis_run(_codes)
    r = client.post(RESET_OK, json={"phone": PHONE, "code": CODE, "new_password": "newpass1"})
    assert r.status_code == 400
    assert user.password_hash == old_hash


def test_reset_code_does_not_sign_in_by_sms(make_client, sms):
    user = _user(username="ali", phone=PHONE, password_hash=_hash("oldpass1"))
    client, _ = make_client(user)
    _reset_request(client)
    r = client.post("/api/v1/auth/otp/verify", json={"phone": PHONE, "code": CODE})
    assert r.status_code == 400
