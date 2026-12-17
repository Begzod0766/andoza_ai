"""GET /api/v1/app/version — the mobile app's update policy.

The app asks this on launch: below `min_version` it shows a blocking
"update" screen; `latest_version` (iPhone) overrides the App Store lookup.
Values come from env; empty means no forcing.
"""
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.config import Settings, settings
from app.main import create_app


def _get():
    return TestClient(create_app()).get("/api/v1/app/version")


def _set(monkeypatch, **values):
    for key in (
        "APP_MIN_VERSION_IOS",
        "APP_MIN_VERSION_ANDROID",
        "APP_LATEST_VERSION_IOS",
        "APP_LATEST_VERSION_ANDROID",
    ):
        monkeypatch.setattr(settings, key, values.get(key, ""))


def test_default_forces_nothing(monkeypatch):
    _set(monkeypatch)
    res = _get()
    assert res.status_code == 200
    assert res.json() == {
        "ios": {"min_version": None, "latest_version": None},
        "android": {"min_version": None, "latest_version": None},
    }


def test_values_come_from_settings(monkeypatch):
    _set(
        monkeypatch,
        APP_MIN_VERSION_IOS="1.0.9",
        APP_MIN_VERSION_ANDROID="1.0.8",
        APP_LATEST_VERSION_IOS="1.0.10",
    )
    body = _get().json()
    assert body["ios"] == {"min_version": "1.0.9", "latest_version": "1.0.10"}
    assert body["android"] == {"min_version": "1.0.8", "latest_version": None}


def test_needs_no_auth(monkeypatch):
    _set(monkeypatch)
    # No Authorization header, no cookies: still answers.
    assert _get().status_code == 200


@pytest.mark.parametrize("bad", ["1", "v1.0.9", "1.0.9+44", "1..2", "latest"])
def test_bad_version_is_rejected_at_startup(bad):
    with pytest.raises(ValidationError):
        Settings(APP_MIN_VERSION_IOS=bad)


@pytest.mark.parametrize("good", ["", "1.0", "1.0.10", " 1.0.9 "])
def test_good_version_is_accepted(good):
    s = Settings(APP_MIN_VERSION_ANDROID=good)
    assert s.APP_MIN_VERSION_ANDROID == good.strip()
