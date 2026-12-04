"""A shop's landmark (stores.landmark): a short "near the metro" hint next to the address.
The seller sends it with the application or a later edit, the admin sees it, it is
trimmed and capped at 120 characters, and the migration adds it as nullable so every
existing shop keeps working without one."""
from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.models.store import Store
from app.schemas.admin_catalog import StoreAdminOut, StoreCreate, StoreUpdate
from app.schemas.seller import SellerStoreOut, SellerStoreUpdate, StoreApply
from tests.test_seller import _R, _as, _store, _user, client  # noqa: F401  (fixture)


def test_model_has_a_nullable_landmark_column():
    col = Store.__table__.c["landmark"]
    assert col.nullable and col.type.length == 120


@pytest.mark.parametrize("schema", [StoreCreate, StoreUpdate, StoreApply, SellerStoreUpdate])
def test_landmark_is_trimmed_and_blank_means_none(schema):
    assert schema(name="Do'kon", landmark="  Metro yonida ").landmark == "Metro yonida"
    assert schema(name="Do'kon", landmark="   ").landmark is None


@pytest.mark.parametrize("schema", [StoreApply, SellerStoreUpdate])
def test_a_landmark_over_120_chars_is_refused(schema):
    with pytest.raises(ValidationError):
        schema(name="Do'kon", landmark="x" * 121)


@pytest.mark.parametrize("schema", [StoreAdminOut, SellerStoreOut])
def test_seller_and_admin_outputs_carry_the_landmark(schema):
    assert "landmark" in schema.model_fields


def test_an_application_keeps_address_landmark_and_point(client):  # noqa: F811
    u = _user()
    db = _as(u, [_R(None)])
    res = client.post(
        "/api/v1/seller/store",
        json={
            "name": "Laminat uyi",
            "address": "Bozor ko'chasi 12",
            "landmark": "Metro yonida",
            "lat": 41.311081,
            "lng": 69.240562,
        },
    )
    assert res.status_code == 201, res.text
    store = db.add.call_args.args[0]
    assert (store.address, store.landmark) == ("Bozor ko'chasi 12", "Metro yonida")
    assert res.json()["landmark"] == "Metro yonida"


def test_seller_can_change_and_clear_the_landmark(client):  # noqa: F811
    u = _user()
    store = _store(u)
    _as(u, [_R(store)])
    res = client.patch("/api/v1/seller/store", json={"landmark": "Korzinka ro'parasi"})
    assert res.status_code == 200, res.text
    assert store.landmark == "Korzinka ro'parasi"

    _as(u, [_R(store)])
    res = client.patch("/api/v1/seller/store", json={"landmark": ""})
    assert res.status_code == 200, res.text
    assert store.landmark is None


def test_migration_adds_the_nullable_landmark_column():
    path = next(Path(__file__).resolve().parents[1].joinpath("alembic", "versions").glob("*_store_landmark.py"))
    spec = importlib.util.spec_from_file_location("m", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    assert (mod.revision, mod.down_revision) == ("1786000056", "1786000055")

    added: list[str] = []

    class _Op:
        def add_column(self, table, col):
            assert table == "stores" and col.nullable
            added.append(col.name)

        def drop_column(self, table, name):
            added.remove(name)

    mod.op = _Op()
    mod.upgrade()
    assert added == ["landmark"]
    mod.downgrade()
    assert added == []
