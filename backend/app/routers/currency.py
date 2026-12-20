"""Currency router — exposes the live USD/UZS rate the smeta engine uses.

GET /currency/usd-rate
    Current so'm-per-1-USD rate (cached, see app.services.currency), with where it came
    from and whether it is a stand-in (is_fallback) or older than an hour (is_stale).
"""
from __future__ import annotations

from datetime import date, datetime

from fastapi import APIRouter
from pydantic import BaseModel

from app.services.currency import get_usd_rate_info

router = APIRouter(prefix="/currency")


class UsdRateResponse(BaseModel):
    usd_rate: float
    # The day the rate was fetched (today for the fallback constant, which has none).
    date: str
    # "cbu" | "er_api" | "fallback". Added 2026-12-20; the two fields above are unchanged.
    source: str = "cbu"
    fetched_at: datetime | None = None
    is_fallback: bool = False
    is_stale: bool = False


@router.get("/usd-rate", response_model=UsdRateResponse, summary="Live USD/UZS rate")
async def usd_rate() -> UsdRateResponse:
    info = await get_usd_rate_info()
    day = info.fetched_at.date() if info.fetched_at else date.today()
    return UsdRateResponse(
        usd_rate=info.rate,
        date=day.isoformat(),
        source=info.source,
        fetched_at=info.fetched_at,
        is_fallback=info.is_fallback,
        is_stale=info.is_stale,
    )
