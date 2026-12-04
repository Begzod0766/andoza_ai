"""Waitlist SQL against a real Postgres: one row per contact, first visit wins,
stats per variant and per source.

Needs a migrated database: WAITLIST_PG_TEST_URL locally, or CI's DATABASE_URL.
Without one these skip. Everything runs in one outer transaction that is
rolled back.
"""
from __future__ import annotations

import os
import uuid

import pytest
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.models.waitlist import WaitlistSignup, WaitlistVisit
from app.services.waitlist import compute_stats, record_visit, upsert_signup

_PLACEHOLDER = "postgresql+asyncpg://test:test@localhost/test"


def _url() -> str | None:
    url = os.environ.get("WAITLIST_PG_TEST_URL") or os.environ.get("GUEST_PG_TEST_URL")
    if url:
        return url
    url = os.environ.get("DATABASE_URL")
    return None if not url or url == _PLACEHOLDER else url


pytestmark = pytest.mark.skipif(_url() is None, reason="no Postgres (set WAITLIST_PG_TEST_URL or DATABASE_URL)")


@pytest.fixture
async def db():
    engine = create_async_engine(_url(), poolclass=NullPool)
    try:
        conn = await engine.connect()
    except Exception as exc:  # noqa: BLE001
        await engine.dispose()
        pytest.skip(f"Postgres not reachable: {type(exc).__name__}")
    has_table = (await conn.execute(text("SELECT to_regclass('waitlist_signups')"))).scalar()
    await conn.rollback()
    if not has_table:
        await conn.close()
        await engine.dispose()
        pytest.skip("database is not migrated to head")
    trans = await conn.begin()
    Session = async_sessionmaker(bind=conn, class_=AsyncSession, expire_on_commit=False, join_transaction_mode="create_savepoint")
    try:
        async with Session() as session:
            yield session
    finally:
        await trans.rollback()
        await conn.close()
        await engine.dispose()


def _vid() -> str:
    return str(uuid.uuid4())


async def _signup(db, contact: str, variant: str = "a", **kw) -> bool:
    args = dict(contact=contact, contact_kind="phone", variant=variant, language="uz", utm_source=None,
                visitor_id=None, apartment_state=None, from_abroad=None)
    args.update(kw)
    return await upsert_signup(db, **args)


async def test_first_visit_wins(db):
    vid = _vid()
    await record_visit(db, visitor_id=vid, variant="a", utm_source="zhk-chat", language="uz")
    await record_visit(db, visitor_id=vid, variant="b", utm_source="diaspora", language="ru")
    rows = (await db.execute(select(WaitlistVisit).where(WaitlistVisit.visitor_id == vid))).scalars().all()
    assert len(rows) == 1
    assert (rows[0].variant, rows[0].utm_source) == ("a", "zhk-chat")


async def test_repeat_signup_stays_one_row_and_keeps_first_variant(db):
    assert await _signup(db, "+998900000001", "a", utm_source="usta") is True
    assert await _signup(db, "+998900000001", "b", utm_source="diaspora", apartment_state="korobka", from_abroad=True) is False
    rows = (await db.execute(select(WaitlistSignup).where(WaitlistSignup.contact == "+998900000001"))).scalars().all()
    assert len(rows) == 1
    row = rows[0]
    assert (row.variant, row.price_uzs, row.utm_source) == ("a", 39000, "usta")
    # Blank optional answers are filled in by the second form.
    assert (row.apartment_state, row.from_abroad) == ("korobka", True)


async def test_signup_takes_variant_and_source_from_the_visit(db):
    vid = _vid()
    await record_visit(db, visitor_id=vid, variant="b", utm_source="diaspora", language="ru")
    await _signup(db, "@visitor_user", "a", contact_kind="telegram", visitor_id=vid, utm_source=None)
    row = (await db.execute(select(WaitlistSignup).where(WaitlistSignup.contact == "@visitor_user"))).scalar_one()
    assert (row.variant, row.price_uzs, row.utm_source) == ("b", 59000, "diaspora")


async def test_stats_per_variant_and_source(db):
    base = await compute_stats(db)
    before = {v.variant: (v.visits, v.signups) for v in base.variants}

    for _ in range(3):
        await record_visit(db, visitor_id=_vid(), variant="a", utm_source="zhk-chat", language="uz")
    a_vid = _vid()
    await record_visit(db, visitor_id=a_vid, variant="a", utm_source=None, language="uz")
    b_vid = _vid()
    await record_visit(db, visitor_id=b_vid, variant="b", utm_source="zhk-chat", language="ru")
    await _signup(db, "+998900000002", visitor_id=a_vid)
    await _signup(db, "+998900000003", visitor_id=b_vid)
    await _signup(db, "+998900000003", visitor_id=b_vid)  # repeat — still one

    stats = await compute_stats(db)
    after = {v.variant: (v.visits, v.signups) for v in stats.variants}
    assert after["a"] == (before["a"][0] + 4, before["a"][1] + 1)
    assert after["b"] == (before["b"][0] + 1, before["b"][1] + 1)
    assert [v.price_uzs for v in stats.variants] == [39000, 59000]

    src = {(s.utm_source, s.variant): (s.visits, s.signups) for s in stats.sources}
    assert src[("zhk-chat", "a")][0] >= 3
    assert src[("zhk-chat", "b")][1] >= 1
    assert (None, "a") in src  # visits without a tag are a source of their own


async def test_signups_count_is_unique_contacts(db):
    n0 = (await db.execute(select(func.count()).select_from(WaitlistSignup))).scalar_one()
    for _ in range(3):
        await _signup(db, "+998900000004")
    n1 = (await db.execute(select(func.count()).select_from(WaitlistSignup))).scalar_one()
    assert n1 == n0 + 1
