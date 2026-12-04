"""«Korobka smetasi» waitlist — public visit/signup, admin numbers.

Spec: docs/superpowers/specs/2026-12-04-smeta-navbat-design.md. No payment is
taken. Contacts never go to the log; the client IP is only a Redis rate-limit
key that expires within the hour.
"""
from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

import structlog
from fastapi import APIRouter, HTTPException, Request, Response, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select

from app.api.v1.deps import AdminUser, DbSession
from app.core.cache import get_redis
from app.models.waitlist import WaitlistSignup
from app.routers.auth import _enforce_rate_limit, _get_client_ip
from app.services.waitlist import (
    InvalidContact,
    WaitlistStats,
    compute_stats,
    normalize_contact,
    normalize_source,
    record_visit,
    upsert_signup,
)

logger = structlog.get_logger(__name__)

router = APIRouter(prefix="/waitlist", tags=["waitlist"])
admin_router = APIRouter(prefix="/admin/waitlist", tags=["admin-waitlist"])

_VISIT_LIMIT, _SIGNUP_LIMIT, _WINDOW = 60, 5, 3600
_TOO_MANY = "Juda ko'p so'rov yuborildi. Birozdan so'ng qayta urinib ko'ring."

Variant = Literal["a", "b"]
Language = Literal["uz", "ru", "en"]


def _visitor(value: str | None) -> str | None:
    if value is None:
        return None
    try:
        return str(uuid.UUID(value))
    except ValueError as exc:
        raise ValueError("visitor_id must be a UUID") from exc


class VisitIn(BaseModel):
    visitor_id: str
    variant: Variant
    utm_source: str | None = Field(default=None, max_length=200)
    language: Language

    _check_visitor = field_validator("visitor_id")(_visitor)


class SignupIn(BaseModel):
    contact_kind: Literal["phone", "telegram"]
    contact: str = Field(max_length=100)
    visitor_id: str | None = None
    variant: Variant
    utm_source: str | None = Field(default=None, max_length=200)
    language: Language
    apartment_state: Literal["korobka", "secondary"] | None = None
    from_abroad: bool | None = None
    # Honeypot: hidden from people, filled in by naive bots.
    website: str | None = Field(default=None, max_length=500)

    _check_visitor = field_validator("visitor_id")(_visitor)


class SignupOut(BaseModel):
    ok: bool = True


class AdminSignupOut(BaseModel):
    contact: str
    contact_kind: str
    variant: str
    price_uzs: int
    language: str
    utm_source: str | None
    apartment_state: str | None
    from_abroad: bool | None
    created_at: datetime

    model_config = {"from_attributes": True}


async def _limit(request: Request, name: str, limit: int) -> None:
    await _enforce_rate_limit(get_redis(), f"waitlist_{name}_ip:{_get_client_ip(request)}", limit, _WINDOW, _TOO_MANY)


@router.post("/visit", status_code=status.HTTP_204_NO_CONTENT, summary="Count one anonymous visit of /smeta")
async def visit(body: VisitIn, request: Request, db: DbSession) -> Response:
    await _limit(request, "visit", _VISIT_LIMIT)
    await record_visit(db, visitor_id=body.visitor_id, variant=body.variant, utm_source=normalize_source(body.utm_source), language=body.language)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/signup", response_model=SignupOut, status_code=status.HTTP_201_CREATED, summary="Join the Korobka smetasi waitlist")
async def signup(body: SignupIn, request: Request, db: DbSession) -> SignupOut:
    await _limit(request, "signup", _SIGNUP_LIMIT)
    if body.website:
        logger.info("waitlist_honeypot")
        return SignupOut()
    try:
        contact = normalize_contact(body.contact_kind, body.contact)
    except InvalidContact:
        if body.contact_kind == "phone":
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Telefon raqami noto'g'ri: +998 90 123 45 67 ko'rinishida yozing")
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Telegram username noto'g'ri: 5–32 belgi, lotin harflari, raqam va _")
    source = normalize_source(body.utm_source)
    is_new = await upsert_signup(
        db,
        contact=contact,
        contact_kind=body.contact_kind,
        variant=body.variant,
        language=body.language,
        utm_source=source,
        visitor_id=body.visitor_id,
        apartment_state=body.apartment_state,
        from_abroad=body.from_abroad,
    )
    # Never the contact itself.
    logger.info("waitlist_signup", new=is_new, variant=body.variant, utm_source=source)
    return SignupOut()


@admin_router.get("/stats", response_model=WaitlistStats, summary="Visits, signups and rate per price variant and per source")
async def stats(_: AdminUser, db: DbSession) -> WaitlistStats:
    return await compute_stats(db)


@admin_router.get("/signups", response_model=list[AdminSignupOut], summary="Waitlist contacts, newest first (for the launch message)")
async def signups(_: AdminUser, db: DbSession) -> list[WaitlistSignup]:
    return list((await db.execute(select(WaitlistSignup).order_by(WaitlistSignup.created_at.desc()))).scalars().all())
