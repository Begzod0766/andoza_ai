"""«Korobka smetasi» waitlist: contact normalisation, visits, signups, stats.

Spec: docs/superpowers/specs/2026-12-04-smeta-navbat-design.md. Contacts are
personal data — nothing here logs them.
"""
from __future__ import annotations

import re

from pydantic import BaseModel, computed_field
from sqlalchemy import func, literal_column, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.waitlist import WaitlistSignup, WaitlistVisit

# The two prices under test (pricing.md §6). Nobody is charged.
PRICES: dict[str, int] = {"a": 39000, "b": 59000}


class InvalidContact(ValueError):
    pass


_TELEGRAM = re.compile(r"^[a-z][a-z0-9_]{4,31}$")
_TELEGRAM_LINK = re.compile(r"^(?:https?://)?(?:www\.)?t(?:elegram)?\.me/", re.IGNORECASE)
_SOURCE = re.compile(r"^[a-z0-9_-]{1,40}$")


def normalize_contact(kind: str, raw: str) -> str:
    """`+998XXXXXXXXX` for a phone, `@username` (lower case) for Telegram."""
    raw = (raw or "").strip()
    if kind == "phone":
        digits = re.sub(r"[\s\-()+.]", "", raw)
        if not digits.isdigit():
            raise InvalidContact("phone")
        if len(digits) == 9:
            digits = "998" + digits
        if len(digits) != 12 or not digits.startswith("998"):
            raise InvalidContact("phone")
        return "+" + digits
    if kind == "telegram":
        name = _TELEGRAM_LINK.sub("", raw).lstrip("@").strip("/").lower()
        if not _TELEGRAM.match(name):
            raise InvalidContact("telegram")
        return "@" + name
    raise InvalidContact(kind)


def normalize_source(raw: str | None) -> str | None:
    """A link's `utm_source` tag, or None for anything that is not a plain tag."""
    tag = (raw or "").strip().lower()
    return tag if _SOURCE.match(tag) else None


def _rate(signups: int, visits: int) -> float:
    return round(100 * signups / visits, 1) if visits else 0.0


class VariantStats(BaseModel):
    variant: str
    price_uzs: int
    visits: int
    signups: int

    @computed_field  # type: ignore[prop-decorator]
    @property
    def rate(self) -> float:
        return _rate(self.signups, self.visits)


class SourceStats(BaseModel):
    utm_source: str | None
    variant: str
    visits: int
    signups: int

    @computed_field  # type: ignore[prop-decorator]
    @property
    def rate(self) -> float:
        return _rate(self.signups, self.visits)


class Totals(BaseModel):
    visits: int
    signups: int

    @computed_field  # type: ignore[prop-decorator]
    @property
    def rate(self) -> float:
        return _rate(self.signups, self.visits)


class WaitlistStats(BaseModel):
    variants: list[VariantStats]
    sources: list[SourceStats]

    @computed_field  # type: ignore[prop-decorator]
    @property
    def total(self) -> Totals:
        return Totals(visits=sum(v.visits for v in self.variants), signups=sum(v.signups for v in self.variants))


async def record_visit(db: AsyncSession, *, visitor_id: str, variant: str, utm_source: str | None, language: str) -> None:
    """One row per browser; the first visit's variant and source stay."""
    await db.execute(
        insert(WaitlistVisit)
        .values(visitor_id=visitor_id, variant=variant, utm_source=utm_source, language=language)
        .on_conflict_do_nothing(index_elements=["visitor_id"])
    )


async def upsert_signup(
    db: AsyncSession,
    *,
    contact: str,
    contact_kind: str,
    variant: str,
    language: str,
    utm_source: str | None,
    visitor_id: str | None,
    apartment_state: str | None,
    from_abroad: bool | None,
) -> bool:
    """Save a signup; True when the contact is new. A repeat keeps the first
    variant, price and source (the A/B split must not move) and only fills in
    optional answers left blank before. The visitor's recorded visit decides the
    variant and the source, so a signup counts where its visit counted."""
    if visitor_id:
        visit = (await db.execute(select(WaitlistVisit).where(WaitlistVisit.visitor_id == visitor_id))).scalar_one_or_none()
        if visit is not None:
            variant = visit.variant
            utm_source = visit.utm_source or utm_source

    stmt = insert(WaitlistSignup).values(
        contact=contact,
        contact_kind=contact_kind,
        variant=variant,
        price_uzs=PRICES[variant],
        language=language,
        utm_source=utm_source,
        visitor_id=visitor_id,
        apartment_state=apartment_state,
        from_abroad=from_abroad,
    )
    stmt = stmt.on_conflict_do_update(
        index_elements=["contact"],
        set_={
            "apartment_state": func.coalesce(WaitlistSignup.apartment_state, stmt.excluded.apartment_state),
            "from_abroad": func.coalesce(WaitlistSignup.from_abroad, stmt.excluded.from_abroad),
            "updated_at": func.now(),
        },
    ).returning(literal_column("(xmax = 0)"))  # 0 on a fresh insert; DO UPDATE sets it
    return bool((await db.execute(stmt)).scalar_one())


async def compute_stats(db: AsyncSession) -> WaitlistStats:
    visits = dict((await db.execute(select(WaitlistVisit.variant, func.count()).group_by(WaitlistVisit.variant))).all())
    signups = dict((await db.execute(select(WaitlistSignup.variant, func.count()).group_by(WaitlistSignup.variant))).all())
    variants = [
        VariantStats(variant=v, price_uzs=PRICES[v], visits=visits.get(v, 0), signups=signups.get(v, 0)) for v in PRICES
    ]

    by_source: dict[tuple[str | None, str], list[int]] = {}
    for src, var, n in (await db.execute(
        select(WaitlistVisit.utm_source, WaitlistVisit.variant, func.count()).group_by(WaitlistVisit.utm_source, WaitlistVisit.variant)
    )).all():
        by_source.setdefault((src, var), [0, 0])[0] = n
    for src, var, n in (await db.execute(
        select(WaitlistSignup.utm_source, WaitlistSignup.variant, func.count()).group_by(WaitlistSignup.utm_source, WaitlistSignup.variant)
    )).all():
        by_source.setdefault((src, var), [0, 0])[1] = n
    sources = [
        SourceStats(utm_source=src, variant=var, visits=v, signups=s)
        for (src, var), (v, s) in sorted(by_source.items(), key=lambda kv: (-kv[1][0], kv[0][0] or "", kv[0][1]))
    ]
    return WaitlistStats(variants=variants, sources=sources)
