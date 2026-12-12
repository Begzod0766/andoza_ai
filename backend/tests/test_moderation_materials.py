"""Admins review shops' tile and parquet: the pending queue, approve, reject (2026-12-12)."""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.main import app
from tests.test_seller import _R, _store, _user
from tests.test_seller_materials import _as, _row

BASE = "/api/v1/admin/moderation"


@pytest.fixture
def client():
    yield TestClient(app)
    app.dependency_overrides.clear()


def test_pending_lists_materials(client):
    store = _store(_user())
    m = _row(store, "pending")
    m.store = store
    db = _as(_user(is_admin=True), [_R(many=[]), _R(many=[]), _R(many=[]), _R(many=[]), _R(many=[m])])
    res = client.get(f"{BASE}/pending")
    assert res.status_code == 200
    [item] = res.json()["materials"]
    assert item["id"] == str(m.id) and item["store_name"] == store.name and item["store_id"] == str(store.id)
    assert (item["category"], item["finish"], item["tile_w_mm"], item["surface"]) == ("plitka", "glossy", 600, "pol")
    sql = str(db.execute.call_args_list[-1].args[0].compile(compile_kwargs={"literal_binds": True}))
    assert "materials.status = 'pending'" in sql and "ORDER BY materials.created_at" in sql


def test_approve_material(client):
    m = _row(_store(_user()), "pending", moderation_note="eski")
    _as(_user(is_admin=True), [_R(m)])
    assert client.post(f"{BASE}/materials/{m.id}/approve").status_code == 204
    assert (m.status, m.moderation_note, m.is_active) == ("approved", None, True)


def test_reject_material_with_note(client):
    m = _row(_store(_user()), "pending")
    _as(_user(is_admin=True), [_R(m)])
    assert client.post(f"{BASE}/materials/{m.id}/reject", json={"note": " Narx xato "}).status_code == 204
    assert (m.status, m.moderation_note) == ("rejected", "Narx xato")


def test_non_admin_403(client):
    m = _row(_store(_user()), "pending")
    _as(_user(), [_R(m)])
    assert client.post(f"{BASE}/materials/{m.id}/approve").status_code == 403


def test_not_pending_409(client):
    for status in ("approved", "rejected"):
        m = _row(_store(_user()), status)
        _as(_user(is_admin=True), [_R(m)])
        assert client.post(f"{BASE}/materials/{m.id}/approve").status_code == 409, status


def test_missing_404(client):
    import uuid
    _as(_user(is_admin=True), [_R(None)])
    assert client.post(f"{BASE}/materials/{uuid.uuid4()}/approve").status_code == 404
