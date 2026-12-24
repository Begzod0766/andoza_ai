"""The AI designer (and the room-builder agent) is only offered furniture it can place: pieces with a 3-D model.

A shop listing without a GLB (the photo-only demo stores, or an admin entry whose
model is not uploaded yet) shows in the shop, but the studio cannot render it, so
a plan that picked it would place an invisible piece.
"""
from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from fastapi.testclient import TestClient
from sqlalchemy.dialects import postgresql

from app.database import get_db
from app.main import app
from app.routers.ai import _load_all_furniture, _run_design
from app.services.ai_designer import DesignPlan

PLAN = DesignPlan(title="t", summary="s", walls={}, floor={}, lights=[], furniture=[])


async def test_the_designer_catalog_query_excludes_furniture_without_a_model():
    db = AsyncMock()
    db.execute = AsyncMock(return_value=MagicMock(scalars=lambda: MagicMock(all=lambda: [])))
    room = SimpleNamespace(name="Xona", ceiling_h=2.7, geometry=None)
    with patch("app.routers.ai.design_room", new=AsyncMock(return_value=PLAN)):
        await _run_design(room, "zamonaviy mehmonxona", None, db, "user-1")

    # The furniture query is the first; the shop's wallpapers, floors and paints follow it.
    stmt = db.execute.await_args_list[0].args[0]
    sql = str(stmt.compile(dialect=postgresql.dialect()))
    assert "furniture.glb_key IS NOT NULL" in sql
    assert "furniture.is_active IS true" in sql


async def test_the_room_builder_agent_catalog_excludes_furniture_without_a_model():
    db = AsyncMock()
    db.execute = AsyncMock(return_value=MagicMock(scalars=lambda: MagicMock(all=lambda: [])))
    assert await _load_all_furniture(db) == []
    sql = str(db.execute.await_args.args[0].compile(dialect=postgresql.dialect()))
    assert "furniture.glb_key IS NOT NULL" in sql


# ---------------------------------------------------------------------------
# GET /furniture?has_model=true: the studio loads only what it can place
# ---------------------------------------------------------------------------

class _ListResult:
    def scalar_one(self):
        return 0

    def scalars(self):
        return self

    def all(self):
        return []


def _list_sql(query: str) -> list[str]:
    db = AsyncMock()
    db.execute = AsyncMock(return_value=_ListResult())
    app.dependency_overrides[get_db] = lambda: db
    try:
        response = TestClient(app).get(f"/api/v1/furniture{query}")
        assert response.status_code == 200
    finally:
        app.dependency_overrides.clear()
    return [str(c.args[0].compile(dialect=postgresql.dialect())) for c in db.execute.call_args_list]


def test_the_studio_list_has_only_models_with_a_file():
    sent = _list_sql("?has_model=true&per_page=100")
    assert len(sent) == 2  # the page and its count agree
    assert all("furniture.glb_key IS NOT NULL" in sql for sql in sent)


def test_the_shop_list_still_has_photo_only_items():
    sent = _list_sql("?per_page=100")
    assert sent and not any("glb_key IS NOT NULL" in sql for sql in sent)


# ---------------------------------------------------------------------------
# GET /furniture pages are stable and searchable, so every product can be reached
# ---------------------------------------------------------------------------

def test_the_furniture_list_has_a_stable_order():
    page_sql = _list_sql("?per_page=60&page=2")[-1]
    assert "ORDER BY (furniture.price_uzs > " in page_sql
    assert "DESC NULLS LAST, furniture.created_at DESC, furniture.id" in page_sql
    studio_sql = _list_sql("?has_model=true")[-1]
    assert "ORDER BY furniture.created_at DESC, furniture.id" in studio_sql
    assert "OFFSET" in page_sql


def test_the_furniture_list_searches_by_name_on_the_server():
    sent = _list_sql("?q=divan")
    assert len(sent) == 2
    assert all("furniture.name_uz ILIKE" in sql for sql in sent)


def test_the_materials_list_has_a_stable_order():
    db = AsyncMock()
    db.execute = AsyncMock(return_value=_ListResult())
    app.dependency_overrides[get_db] = lambda: db
    try:
        assert TestClient(app).get("/api/v1/materials?per_page=100").status_code == 200
    finally:
        app.dependency_overrides.clear()
    page_sql = str(db.execute.call_args_list[-1].args[0].compile(dialect=postgresql.dialect()))
    assert "ORDER BY materials.created_at DESC, materials.id" in page_sql


async def test_the_designer_offers_only_shop_furniture():
    """Owner, 2026-12-18: only a shop's piece (one a user can buy) is offered."""
    def row(fid, store, category="divan"):
        return SimpleNamespace(
            id=fid, name_uz=fid, category=category, room_type=None, placement="pol", styles=[],
            footprint_w=2.0, footprint_d=0.9, store_id=store,
        )

    rows = [row("shop-sofa", "s1"), row("lib-sofa", None)]
    db = AsyncMock()
    db.execute = AsyncMock(return_value=MagicMock(scalars=lambda: MagicMock(all=lambda: rows)))
    room = SimpleNamespace(
        name="Xona", ceiling_h=2.7, geometry=None,
        state={"furniture": []},
    )
    seen = {}

    async def fake_design(prompt, summary, furniture, **kw):
        seen["ids"] = [f["id"] for f in furniture]
        seen["owned"] = summary["owned_roles"]
        return PLAN

    with patch("app.routers.ai.design_room", new=fake_design), \
         patch("app.routers.ai._load_shop_catalog", new=AsyncMock(return_value=None)):
        await _run_design(room, "zamonaviy mehmonxona", None, db, "user-1")

    assert seen["ids"] == ["shop-sofa"]
    assert "store_id" not in str(seen)
