"""Mobile app update policy.

GET /app/version
    Public, no auth. Per platform: `min_version` (below it the app blocks
    with an "update" screen) and `latest_version` (optional; the iPhone app's
    soft "new version" prompt prefers it to the App Store lookup). Both come
    from env (APP_MIN_VERSION_IOS, ...); null when unset.
"""
from __future__ import annotations

from typing import Optional

from fastapi import APIRouter
from pydantic import BaseModel

from app.config import settings

router = APIRouter(prefix="/app")


class PlatformVersion(BaseModel):
    min_version: Optional[str] = None
    latest_version: Optional[str] = None


class AppVersionResponse(BaseModel):
    ios: PlatformVersion
    android: PlatformVersion


def _platform(min_version: str, latest_version: str) -> PlatformVersion:
    return PlatformVersion(
        min_version=min_version or None,
        latest_version=latest_version or None,
    )


@router.get("/version", response_model=AppVersionResponse, summary="Mobile app update policy")
async def app_version() -> AppVersionResponse:
    return AppVersionResponse(
        ios=_platform(settings.APP_MIN_VERSION_IOS, settings.APP_LATEST_VERSION_IOS),
        android=_platform(settings.APP_MIN_VERSION_ANDROID, settings.APP_LATEST_VERSION_ANDROID),
    )
