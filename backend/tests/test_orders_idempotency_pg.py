"""Order idempotency against a real Postgres: the unique (user_id, idempotency_key)
constraint, the savepoint that catches a racing duplicate, and the server default
of payment_status. Skips without a migrated database (CI's DATABASE_URL).
"""
from __future__ import annotations

import uuid

import pytest
from fastapi import HTTPException, Response
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.models.material import Material
from app.models.order import Order
from app.models.store import Store
from app.models.user import User
from app.routers.orders import create_order
from app.schemas.order import OrderCreate
from tests.test_guest_pg import _url

pytestmark = pytest.mark.skipif(_url() is None, reason="no Postgres (set GUEST_PG_TEST_URL or DATABASE_URL)")


@pytest.fixture
async def pg():
    engine = create_async_engine(_url(), poolclass=NullPool)
    try:
        conn = await engine.connect()
    except Exception as exc:  # noqa: BLE001
        await engine.dispose()
        pytest.skip(f"Postgres not reachable: {type(exc).__name__}")
    migrated = (await conn.execute(text(
        "SELECT 1 FROM information_schema.columns WHERE table_name='orders' AND column_name='idempotency_key'"
    ))).scalar()
    await conn.rollback()
    if not migrated:
        await conn.close()
        await engine.dispose()
        pytest.skip("database is not migrated to head")
    trans = await conn.begin()
    Session = async_sessionmaker(
        bind=conn, class_=AsyncSession, expire_on_commit=False, join_transaction_mode="create_savepoint",
    )
    try:
        yield Session
    finally:
        await trans.rollback()
        await conn.close()
        await engine.dispose()


async def _world(db):
    user = User(id=uuid.uuid4(), language="uz", is_guest=False)
    store = Store(name="Bo'yoq uyi", status="approved", is_active=True)
    db.add_all([user, store])
    await db.flush()
    paint = Material(store_id=store.id, category="boyoq", name_uz="Oq bo'yoq", unit="litr",
                     price_uzs=50_000, is_active=True, status="approved")
    db.add(paint)
    await db.flush()
    return user, paint


async def _orders(db, user) -> int:
    return (await db.execute(select(func.count()).select_from(Order).where(Order.user_id == user.id))).scalar_one()


async def test_same_key_same_order_other_content_conflict(pg):
    async with pg() as db:
        user, paint = await _world(db)
        key = uuid.uuid4()
        body = OrderCreate(dealer_name="Bo'yoq uyi", idempotency_key=key,
                           lines=[{"material_id": paint.id, "quantity": 2, "expected_unit_price_uzs": 50_000}])
        first = await create_order(body, Response(), user, db)
        assert first.payment_status == "unpaid"

        again = Response()
        second = await create_order(body, again, user, db)
        assert second.id == first.id and again.status_code == 200
        assert await _orders(db, user) == 1

        other = OrderCreate(dealer_name="Bo'yoq uyi", idempotency_key=key,
                            lines=[{"material_id": paint.id, "quantity": 7}])
        with pytest.raises(HTTPException) as exc:
            await create_order(other, Response(), user, db)
        assert exc.value.status_code == 409 and exc.value.detail["code"] == "idempotency_conflict"
        assert await _orders(db, user) == 1


async def test_a_duplicate_that_raced_past_the_lookup_gets_the_first_order(pg, monkeypatch):
    """Two requests both miss the lookup; the unique key lets one insert, the other
    is caught by the savepoint and answered with the order already made."""
    from app.routers import orders as orders_router

    async with pg() as db:
        user, paint = await _world(db)
        key = uuid.uuid4()
        body = OrderCreate(dealer_name="Bo'yoq uyi", idempotency_key=key,
                           lines=[{"material_id": paint.id, "quantity": 2}])
        first = await create_order(body, Response(), user, db)

        real = orders_router._order_by_key
        calls = {"n": 0}

        async def _miss_once(db_, user_id, k):
            calls["n"] += 1
            return None if calls["n"] == 1 else await real(db_, user_id, k)

        monkeypatch.setattr(orders_router, "_order_by_key", _miss_once)
        resp = Response()
        second = await create_order(body, resp, user, db)
        assert second.id == first.id and resp.status_code == 200
        assert await _orders(db, user) == 1


async def test_orders_without_a_key_never_collide(pg):
    async with pg() as db:
        user, paint = await _world(db)
        body = OrderCreate(dealer_name="Bo'yoq uyi", lines=[{"material_id": paint.id, "quantity": 1}])
        await create_order(body, Response(), user, db)
        await create_order(body, Response(), user, db)
        assert await _orders(db, user) == 2


@pytest.mark.asyncio
async def test_retail_lookup_ignores_showroom_and_estimate_only_inventory(pg):
    from app.models.furniture import Furniture
    from app.routers.orders import _lookup_catalog

    async with pg() as db:
        _, paint = await _world(db)
        demo = Store(name="Sample", status="approved", is_active=True, is_demo=True)
        db.add(demo)
        await db.flush()
        sample = Material(store_id=demo.id, category="boyoq", name_uz="Sample", unit="litr",
                          price_uzs=50_000, is_active=True, status="approved")
        pieces = [
            Furniture(store_id=store_id, category="divan", name_uz="Sofa",
                      price_uzs=500_000, price_estimated=estimated)
            for store_id, estimated in [(paint.store_id, False), (paint.store_id, True), (demo.id, False)]
        ]
        db.add_all([sample, *pieces])
        await db.flush()
        found = await _lookup_catalog(db, {paint.id, sample.id}, {piece.id for piece in pieces})
        assert set(found) == {("m", paint.id), ("f", pieces[0].id)}
