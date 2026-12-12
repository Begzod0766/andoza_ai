"""Seller-added tile and parquet wait for an admin (2026-12-12 categories design).

What these pin: the new materials columns and their checks exist with safe defaults
(existing rows read as approved); every buyer-facing read of materials requires
status = 'approved' (the public list and the estimate catalogue also keep is_active and
the open-shop rule), so a pending or rejected seller price never reaches a list, an
order or an estimate. Statements are captured from a stubbed session.
"""
from __future__ import annotations

import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.dialects import postgresql

from app.database import get_db
from app.main import app
from app.models.material import Material
from app.models.store import material_live


def _sql(stmt) -> str:
    return str(stmt.compile(dialect=postgresql.dialect()))


class _Result:
    def __init__(self, one=None, many=()):
        self._one, self._many = one, list(many)

    def scalar_one(self):
        return self._one

    def scalars(self):
        return self

    def all(self):
        return self._many


def _capturing_db():
    seen: list = []

    async def _execute(stmt, *a, **kw):
        seen.append(stmt)
        return _Result(0, [])

    db = MagicMock()
    db.execute = AsyncMock(side_effect=_execute)
    return db, seen


def test_columns_and_defaults():
    cols = Material.__table__.c
    assert cols.status.server_default.arg == "approved"
    assert not cols.status.nullable
    for name in ("moderation_note", "finish", "tile_w_mm", "tile_h_mm", "surface", "thickness_mm", "uploaded_by"):
        assert cols[name].nullable, name
    names = {c.name for c in Material.__table__.constraints if c.name}
    assert {"ck_materials_status", "ck_materials_finish", "ck_materials_surface", "ck_materials_tile_size_pair"} <= names


def test_live_clause_requires_approved():
    sql = _sql(select(Material).where(material_live()))
    assert "materials.status = " in sql and "materials.is_active" in sql and "stores" in sql


def test_public_list_uses_live():
    db, seen = _capturing_db()
    app.dependency_overrides[get_db] = lambda: db
    try:
        with patch("app.routers.catalog.cache_get", new=AsyncMock(return_value=None)), \
             patch("app.routers.catalog.cache_set", new=AsyncMock()):
            res = TestClient(app).get("/api/v1/materials")
    finally:
        app.dependency_overrides.pop(get_db, None)
    assert res.status_code == 200
    assert seen and all("materials.status = " in _sql(s) for s in seen)


async def test_estimate_loader_uses_live():
    from app.services.estimate_catalog import load_estimate_catalog

    db, seen = _capturing_db()
    await load_estimate_catalog(db)
    material_reads = [s for s in seen if "FROM materials" in _sql(s)]
    assert material_reads and all("materials.status = " in _sql(s) for s in material_reads)


@pytest.mark.parametrize("loader", ["room_state", "estimate"])
async def test_picked_material_loaders_require_approved(loader):
    """A picked tile whose price edit sent it back to review must not price the room."""
    db, seen = _capturing_db()
    room = SimpleNamespace(surfaces={"floor": str(uuid.uuid4())})
    if loader == "room_state":
        from app.routers.room_state import _load_materials_for_room
        await _load_materials_for_room(room, db)
    else:
        from app.routers.estimate import _load_materials
        await _load_materials(room, db)
    assert seen and "materials.status = " in _sql(seen[-1])


def _list_sql(params: str):
    db, seen = _capturing_db()
    app.dependency_overrides[get_db] = lambda: db
    keys: list = []
    try:
        with patch("app.routers.catalog.cache_get", new=AsyncMock(side_effect=lambda k: keys.append(k))), \
             patch("app.routers.catalog.cache_set", new=AsyncMock()):
            res = TestClient(app).get(f"/api/v1/materials{params}")
    finally:
        app.dependency_overrides.pop(get_db, None)
    return res, [_sql(s) for s in seen], keys


def test_surface_pol_filter():
    res, sqls, keys = _list_sql("?category=plitka&surface=pol")
    assert res.status_code == 200
    assert sqls and all("materials.surface IS NULL OR materials.surface IN" in s for s in sqls)
    assert "pol" in keys[0]


def test_no_surface_param_unchanged():
    res, sqls, _ = _list_sql("?category=plitka")
    assert res.status_code == 200 and sqls
    assert all("materials.surface IS NULL" not in s and "materials.surface IN" not in s for s in sqls)


def test_bad_surface_422():
    res, _, _ = _list_sql("?surface=both")
    assert res.status_code == 422


def test_public_out_carries_tile_fields():
    from app.schemas.material import MaterialOut

    for f in ("finish", "tile_w_mm", "tile_h_mm", "surface", "thickness_mm"):
        assert f in MaterialOut.model_fields, f
