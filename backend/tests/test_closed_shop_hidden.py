"""
A shop that is pending, rejected or switched off (stores.is_active = false)
must take its catalog with it: its furniture and materials disappear from the
public lists and can no longer be ordered. Otherwise a shopper orders from a
rejected shop whose owner is locked out of /seller/orders, and nobody can
fulfil the order.

Items with no shop (store_id IS NULL, admin-owned) stay visible.

The DB is stubbed; the tests read the SQL the routers send, the same way
test_catalog_materials.py does.
"""
from __future__ import annotations

import uuid
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi.testclient import TestClient

from app.api.v1.deps import get_current_active_user
from app.database import get_db
from app.main import app


class _Result:
    def __init__(self, one=0, many=()):
        self._one = one
        self._many = list(many)

    def scalar_one(self):
        return self._one

    def scalar_one_or_none(self):
        return None

    def scalars(self):
        return self

    def all(self):
        return self._many


def _compiled(stmt) -> str:
    return str(stmt.compile(compile_kwargs={"literal_binds": True})).lower()


def _hides_closed_shops(sql: str) -> bool:
    return "stores.is_active" in sql and "store_id is null" in sql


@pytest.fixture
def db():
    db = AsyncMock()
    db.execute = AsyncMock(return_value=_Result())
    app.dependency_overrides[get_db] = lambda: db
    yield db
    app.dependency_overrides.clear()


@pytest.fixture
def client():
    yield TestClient(app)


@pytest.mark.parametrize("path", ["/api/v1/furniture", "/api/v1/materials"])
def test_public_lists_hide_items_of_closed_shops(client, db, path):
    response = client.get(path)
    assert response.status_code == 200
    sent = [_compiled(call.args[0]) for call in db.execute.call_args_list]
    assert sent, "the list query was never sent"
    # Both the page query and the count query, or the total disagrees with the page.
    assert all(_hides_closed_shops(sql) for sql in sent), sent


@pytest.mark.parametrize("ref", ["furniture_id", "material_id"])
def test_items_of_closed_shops_cannot_be_ordered(client, db, ref):
    user = MagicMock(id=uuid.uuid4(), is_active=True, is_admin=False)
    app.dependency_overrides[get_current_active_user] = lambda: user
    line = {ref: str(uuid.uuid4()), "product_name": "x", "unit": "dona", "unit_price_uzs": 1, "quantity": 1}

    response = client.post("/api/v1/orders", json={"dealer_name": "x", "lines": [line]})

    assert response.status_code == 400  # nothing found: the shop is closed
    lookup = _compiled(db.execute.call_args_list[0].args[0])
    assert _hides_closed_shops(lookup), lookup
    assert "stores.is_demo is false" in lookup and "5b39f95f" in lookup
    if ref == "furniture_id":
        assert "price_estimated is false" in lookup


@pytest.mark.parametrize("path", ["/api/v1/furniture", "/api/v1/materials"])
def test_retail_excludes_qa_and_demo_before_paging(client, db, path):
    assert client.get(path).status_code == 200
    sent = [_compiled(call.args[0]) for call in db.execute.call_args_list]
    assert len(sent) == 2
    for sql in sent:
        assert "stores.is_demo is false" in sql and "5b39f95f" in sql and "e759fe61" in sql
        if "materials" in path:
            assert "fff16953" in sql
        if "furniture" in path:
            assert "price_estimated is false" in sql


@pytest.mark.parametrize("path", ["/api/v1/furniture?has_model=true", "/api/v1/materials?studio=true"])
def test_studio_can_still_use_samples(client, db, path):
    assert client.get(path).status_code == 200
    sent = [_compiled(call.args[0]) for call in db.execute.call_args_list]
    assert len(sent) == 2
    assert all("stores.is_demo" not in sql and "price_estimated is false" not in sql for sql in sent)


def test_studio_and_estimate_materials_exclude_fixtures_without_hiding_reference_prices():
    """Execute the actual Studio/estimate predicate against active, approved inventory."""
    from sqlalchemy import create_engine, select

    from app.models.material import Material
    from app.models.store import MISFILED_FLOOR_ID, QA_SOCKET_ID, QA_STORES, material_approved, material_live

    engine = create_engine("sqlite://")
    with engine.begin() as db:
        db.exec_driver_sql("CREATE TABLE stores (id TEXT, is_active BOOLEAN, is_demo BOOLEAN)")
        db.exec_driver_sql(
            "CREATE TABLE materials (id TEXT, store_id TEXT, category TEXT, name_uz TEXT, "
            "is_active BOOLEAN, status TEXT)"
        )
        shop, demo = uuid.uuid4(), uuid.uuid4()
        db.exec_driver_sql("INSERT INTO stores VALUES (?, 1, ?)", [
            (shop.hex, 0), (demo.hex, 1), (QA_STORES[0].hex, 0),
        ])
        regular, sample, admin = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
        db.exec_driver_sql("INSERT INTO materials VALUES (?, ?, ?, ?, 1, 'approved')", [
            (QA_SOCKET_ID.hex, shop.hex, "elektr", "Test Socket"),
            (MISFILED_FLOOR_ID.hex, shop.hex, "plitka", "parket obichniy (linoleum)"),
            (regular.hex, shop.hex, "elektr", "Socket"),
            (sample.hex, demo.hex, "plitka", "Kafel"),
            (admin.hex, None, "plitka", "Admin"),
            (uuid.uuid4().hex, QA_STORES[0].hex, "elektr", "Test fixture"),
        ])
        query = select(Material.id).where(material_live())
        assert set(db.scalars(query)) == {regular, sample, admin}
        # A forced pick in an old room must not override the live socket price either.
        assert not db.scalar(select(Material.id).where(material_approved(), Material.id == QA_SOCKET_ID))
        db.exec_driver_sql("UPDATE materials SET name_uz='Kafel' WHERE id=?", (MISFILED_FLOOR_ID.hex,))
        assert MISFILED_FLOOR_ID in db.scalars(query).all()
