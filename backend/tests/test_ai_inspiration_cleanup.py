"""Old or orphaned three-variant sets go with their pictures (spec 2026-12-18 «AI o'zi chizgan ilhom»)."""
from __future__ import annotations

import uuid
from contextlib import asynccontextmanager
from unittest.mock import AsyncMock, MagicMock

from app.tasks.maintenance import cleanup_ai_inspiration_async


def _factory(rows):
    db = MagicMock()
    db.execute = AsyncMock(side_effect=[MagicMock(all=lambda: rows), MagicMock()])
    db.commit = AsyncMock()

    @asynccontextmanager
    async def factory():
        yield db

    return factory, db


async def test_deletes_rows_and_their_pictures_and_survives_a_storage_error():
    a, b = uuid.uuid4(), uuid.uuid4()
    rows = [
        (a, [{"kind": "safe", "image_key": "ai-inspiration/r/a/safe.jpg"}, {"kind": "bold", "image_key": None}]),
        (b, [{"kind": "safe", "image_key": "ai-inspiration/r/b/safe.jpg"}]),
    ]
    factory, db = _factory(rows)
    deleted = []

    async def delete(key):
        if key.endswith("b/safe.jpg"):
            raise OSError("gone")
        deleted.append(key)

    out = await cleanup_ai_inspiration_async(session_factory=factory, delete=delete)
    assert out == {"sets": 2, "files": 1}
    assert deleted == ["ai-inspiration/r/a/safe.jpg"]
    select_sql = str(db.execute.await_args_list[0].args[0])
    assert "ai_concept_sets.created_at <" in select_sql and "rooms.deleted" in select_sql
    assert "DELETE FROM ai_concept_sets" in str(db.execute.await_args_list[1].args[0])
    db.commit.assert_awaited_once()


async def test_nothing_to_delete():
    factory, db = _factory([])
    assert await cleanup_ai_inspiration_async(session_factory=factory, delete=AsyncMock()) == {"sets": 0, "files": 0}
    db.commit.assert_not_awaited()
