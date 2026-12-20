"""
Checkout safety (external review 2026-12-20, items 05, 06, 10, 11).

* 05 — the buyer sends the price they saw; a changed catalog price refuses the
  order with 409 and both prices, so the buyer confirms the new one.
* 06 — an idempotency key per order: the same key and the same content give back
  the order already made; the same key with other content is a 409.
* 10 — an order starts unpaid; the shop marks it paid on delivery.
* 11 — a material its shop marked out of stock cannot be ordered.

The DB session is stubbed; each statement is answered by what it selects from.
"""
from __future__ import annotations

import uuid
from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi.testclient import TestClient

from app.api.v1.deps import get_current_active_user
from app.database import get_db
from app.main import app
from app.models.furniture import Furniture
from app.models.material import Material
from app.models.material_offer import MaterialOffer
from app.models.order import Order, OrderLine


def _user():
    user = MagicMock()
    user.id = uuid.uuid4()
    user.is_active = True
    user.is_admin = False
    return user


class _Result:
    def __init__(self, one=None, many=()):
        self._one = one
        self._many = list(many)

    def scalar_one_or_none(self):
        return self._one

    def scalars(self):
        return self

    def all(self):
        return self._many


def _stamp(obj) -> None:
    if getattr(obj, "id", None) is None:
        obj.id = uuid.uuid4()
    if getattr(obj, "created_at", None) is None:
        obj.created_at = datetime.now(timezone.utc)
    if getattr(obj, "payment_status", None) is None and isinstance(obj, Order):
        obj.payment_status = "unpaid"


def _db(*, materials=(), furniture=(), offers=(), existing=None):
    """A session whose execute() answers by the table a statement reads."""
    db = AsyncMock()
    added: list = []

    async def _execute(stmt, *a, **k):
        sql = str(stmt)
        if "FROM material_offers" in sql:
            return _Result(many=offers)
        if "FROM orders" in sql:
            return _Result(one=existing)
        if "FROM furniture" in sql:
            return _Result(many=furniture)
        return _Result(many=materials)

    def _add(obj) -> None:
        added.append(obj)

    async def _flush() -> None:
        for obj in added:
            _stamp(obj)
            for line in getattr(obj, "lines", []) or []:
                _stamp(line)

    async def _refresh(obj, attribute_names=None):
        _stamp(obj)

    db.execute = AsyncMock(side_effect=_execute)
    db.add = MagicMock(side_effect=_add)
    db.flush = AsyncMock(side_effect=_flush)
    db.refresh = AsyncMock(side_effect=_refresh)
    nested = MagicMock()
    nested.__aenter__ = AsyncMock(return_value=None)
    nested.__aexit__ = AsyncMock(return_value=False)
    db.begin_nested = MagicMock(return_value=nested)
    db.added = added
    return db


@pytest.fixture
def client():
    yield TestClient(app)
    app.dependency_overrides.clear()


def _as(user, db):
    app.dependency_overrides[get_current_active_user] = lambda: user
    app.dependency_overrides[get_db] = lambda: db


def _material(**overrides) -> Material:
    defaults = dict(
        id=uuid.uuid4(), store_id=uuid.uuid4(), category="boyoq", name_uz="Oq bo'yoq",
        unit="litr", price_uzs=50_000, is_active=True,
    )
    defaults.update(overrides)
    return Material(**defaults)


def _furniture(**overrides) -> Furniture:
    defaults = dict(
        id=uuid.uuid4(), category="divan", name_uz="Divan", price_uzs=4_500_000,
        is_active=True, status="approved",
    )
    defaults.update(overrides)
    return Furniture(**defaults)


def _line(item, quantity=2, **extra):
    key = "material_id" if isinstance(item, Material) else "furniture_id"
    return {key: str(item.id), "quantity": quantity, **extra}


# ── 05: the price the buyer saw ─────────────────────────────────────────────


class TestPriceTheBuyerSaw:
    def test_a_changed_price_refuses_the_order_with_both_prices(self, client):
        paint = _material(price_uzs=55_000, name_uz="Oq bo'yoq")
        db = _db(materials=[paint])
        _as(_user(), db)
        response = client.post("/api/v1/orders", json={
            "dealer_name": "Bo'yoq uyi",
            "lines": [_line(paint, expected_unit_price_uzs=50_000)],
        })
        assert response.status_code == 409
        detail = response.json()["detail"]
        assert detail["code"] == "price_changed"
        assert "narx" in detail["message"].lower()
        assert detail["lines"] == [{
            "material_id": str(paint.id), "furniture_id": None, "product_name": "Oq bo'yoq",
            "expected_unit_price_uzs": 50_000, "unit_price_uzs": 55_000,
        }]
        db.add.assert_not_called()

    def test_the_same_price_goes_through(self, client):
        paint = _material(price_uzs=50_000)
        _as(_user(), _db(materials=[paint]))
        response = client.post("/api/v1/orders", json={
            "dealer_name": "Bo'yoq uyi", "lines": [_line(paint, expected_unit_price_uzs=50_000)],
        })
        assert response.status_code == 201
        assert response.json()["total_uzs"] == 100_000

    def test_a_client_that_sends_no_expected_price_is_charged_the_catalog_price(self, client):
        # Older clients (the mobile app before this change) send no expected price.
        paint = _material(price_uzs=55_000)
        _as(_user(), _db(materials=[paint]))
        response = client.post("/api/v1/orders", json={
            "dealer_name": "Bo'yoq uyi",
            "lines": [_line(paint, product_name="x", unit="dona", unit_price_uzs=1)],
        })
        assert response.status_code == 201
        assert response.json()["lines"][0]["unit_price_uzs"] == 55_000

    def test_name_and_unit_come_from_the_catalog(self, client):
        paint = _material(name_uz="Oq bo'yoq", unit="litr")
        sofa = _furniture(name_uz="Burchak divan", store_id=paint.store_id)
        _as(_user(), _db(materials=[paint], furniture=[sofa]))
        response = client.post("/api/v1/orders", json={
            "dealer_name": "Do'kon",
            "lines": [
                _line(paint, product_name="Arzon bo'yoq", unit="tonna"),
                _line(sofa, quantity=1, product_name="Boshqa nom", unit="kg"),
            ],
        })
        assert response.status_code == 201
        names = {(l["product_name"], l["unit"]) for l in response.json()["lines"]}
        assert names == {("Oq bo'yoq", "litr"), ("Burchak divan", "dona")}


# ── 06: idempotency ─────────────────────────────────────────────────────────


def _existing_order(user, paint, *, key, fingerprint, quantity=2):
    order = Order(
        id=uuid.uuid4(), user_id=user.id, dealer_name="Bo'yoq uyi", store_id=paint.store_id,
        total_uzs=paint.price_uzs * quantity, status="accepted", payment_status="unpaid",
        idempotency_key=key, request_fingerprint=fingerprint,
        created_at=datetime.now(timezone.utc),
        lines=[OrderLine(id=uuid.uuid4(), material_id=paint.id, furniture_id=None, product_name=paint.name_uz,
                         unit=paint.unit, unit_price_uzs=paint.price_uzs, quantity=quantity)],
    )
    return order


class TestIdempotency:
    def _body(self, paint, key, quantity=2):
        return {"dealer_name": "Bo'yoq uyi", "idempotency_key": str(key), "lines": [_line(paint, quantity)]}

    def test_the_key_is_stored_with_the_order(self, client):
        paint = _material()
        db = _db(materials=[paint])
        _as(_user(), db)
        key = uuid.uuid4()
        response = client.post("/api/v1/orders", json=self._body(paint, key))
        assert response.status_code == 201
        order = db.added[0]
        assert order.idempotency_key == key
        assert order.request_fingerprint

    def test_the_same_key_and_content_return_the_same_order(self, client):
        from app.routers.orders import order_fingerprint
        from app.schemas.order import OrderCreate

        user, paint, key = _user(), _material(), uuid.uuid4()
        body = self._body(paint, key)
        existing = _existing_order(user, paint, key=key, fingerprint=order_fingerprint(OrderCreate(**body)))
        db = _db(materials=[paint], existing=existing)
        _as(user, db)
        response = client.post("/api/v1/orders", json=body)
        assert response.status_code == 200
        assert response.json()["id"] == str(existing.id)
        db.add.assert_not_called()

    def test_the_same_key_with_other_content_is_a_conflict(self, client):
        from app.routers.orders import order_fingerprint
        from app.schemas.order import OrderCreate

        user, paint, key = _user(), _material(), uuid.uuid4()
        first = self._body(paint, key, quantity=2)
        existing = _existing_order(user, paint, key=key, fingerprint=order_fingerprint(OrderCreate(**first)))
        db = _db(materials=[paint], existing=existing)
        _as(user, db)
        response = client.post("/api/v1/orders", json=self._body(paint, key, quantity=5))
        assert response.status_code == 409
        assert response.json()["detail"]["code"] == "idempotency_conflict"
        db.add.assert_not_called()

    def test_the_fingerprint_ignores_the_names_and_prices_a_client_sends(self):
        from app.routers.orders import order_fingerprint
        from app.schemas.order import OrderCreate

        mid = str(uuid.uuid4())
        a = OrderCreate(dealer_name="D", lines=[{"material_id": mid, "quantity": 2, "expected_unit_price_uzs": 1}])
        b = OrderCreate(dealer_name="D", lines=[{"material_id": mid, "quantity": 2, "product_name": "x",
                                                 "expected_unit_price_uzs": 9}])
        c = OrderCreate(dealer_name="D", lines=[{"material_id": mid, "quantity": 3}])
        assert order_fingerprint(a) == order_fingerprint(b)
        assert order_fingerprint(a) != order_fingerprint(c)

    def test_a_key_is_looked_up_only_among_the_callers_own_orders(self, client):
        paint = _material()
        db = _db(materials=[paint])
        user = _user()
        _as(user, db)
        client.post("/api/v1/orders", json=self._body(paint, uuid.uuid4()))
        lookup = next(str(c.args[0]) for c in db.execute.call_args_list if "FROM orders" in str(c.args[0]))
        assert "orders.user_id" in lookup and "orders.idempotency_key" in lookup

    def test_the_key_must_be_a_uuid(self, client):
        paint = _material()
        _as(_user(), _db(materials=[paint]))
        body = {"dealer_name": "D", "idempotency_key": "not-a-uuid", "lines": [_line(paint)]}
        assert client.post("/api/v1/orders", json=body).status_code == 422


# ── 11: out of stock ────────────────────────────────────────────────────────


class TestOutOfStock:
    def test_a_material_its_shop_marked_out_of_stock_is_refused_by_name(self, client):
        paint = _material(name_uz="Qizil bo'yoq")
        offer = MaterialOffer(material_id=paint.id, store_id=paint.store_id, price_uzs=1, in_stock=False)
        db = _db(materials=[paint], offers=[offer])
        _as(_user(), db)
        response = client.post("/api/v1/orders", json={"dealer_name": "D", "lines": [_line(paint)]})
        assert response.status_code == 409
        detail = response.json()["detail"]
        assert detail["code"] == "out_of_stock"
        assert "Qizil bo'yoq" in detail["message"]
        assert detail["items"] == [{"material_id": str(paint.id), "furniture_id": None, "product_name": "Qizil bo'yoq"}]
        db.add.assert_not_called()

    def test_another_shops_empty_shelf_does_not_matter(self, client):
        paint = _material()
        offer = MaterialOffer(material_id=paint.id, store_id=uuid.uuid4(), price_uzs=1, in_stock=False)
        _as(_user(), _db(materials=[paint], offers=[offer]))
        response = client.post("/api/v1/orders", json={"dealer_name": "D", "lines": [_line(paint)]})
        assert response.status_code == 201


# ── quote: what the cart shows when it is opened again ──────────────────────


class TestQuote:
    def test_current_price_name_and_availability_per_line(self, client):
        paint = _material(price_uzs=60_000, name_uz="Oq bo'yoq", unit="litr")
        empty = _material(name_uz="Ko'k bo'yoq")
        offer = MaterialOffer(material_id=empty.id, store_id=empty.store_id, price_uzs=1, in_stock=False)
        unpriced = _furniture(price_uzs=None, name_uz="Stol")
        gone = uuid.uuid4()
        _as(_user(), _db(materials=[paint, empty], furniture=[unpriced], offers=[offer]))
        response = client.post("/api/v1/orders/quote", json={"lines": [
            {"material_id": str(paint.id)}, {"material_id": str(empty.id)},
            {"furniture_id": str(unpriced.id)}, {"material_id": str(gone)},
        ]})
        assert response.status_code == 200
        lines = response.json()["lines"]
        assert lines[0] == {
            "material_id": str(paint.id), "furniture_id": None, "available": True, "reason": None,
            "product_name": "Oq bo'yoq", "unit": "litr", "unit_price_uzs": 60_000,
            "store_id": str(paint.store_id),
        }
        assert (lines[1]["available"], lines[1]["reason"]) == (False, "out_of_stock")
        assert (lines[2]["available"], lines[2]["reason"]) == (False, "unpriced")
        assert (lines[3]["available"], lines[3]["reason"], lines[3]["unit_price_uzs"]) == (False, "not_found", None)


# ── 10: payment status ──────────────────────────────────────────────────────


class TestPaymentStatus:
    def test_a_new_order_is_unpaid(self, client):
        paint = _material()
        _as(_user(), _db(materials=[paint]))
        response = client.post("/api/v1/orders", json={"dealer_name": "D", "payment_method": "card",
                                                      "lines": [_line(paint)]})
        assert response.status_code == 201
        assert response.json()["payment_status"] == "unpaid"
        assert response.json()["status"] == "accepted"


class TestConflictMessagesAreTranslated:
    def test_the_message_of_a_structured_409_follows_accept_language(self, client):
        paint = _material(price_uzs=55_000)
        _as(_user(), _db(materials=[paint]))
        response = client.post(
            "/api/v1/orders",
            json={"dealer_name": "D", "lines": [_line(paint, expected_unit_price_uzs=50_000)]},
            headers={"Accept-Language": "ru"},
        )
        detail = response.json()["detail"]
        assert detail["code"] == "price_changed"
        assert detail["message"].startswith("Цены")
        assert detail["lines"][0]["unit_price_uzs"] == 55_000
