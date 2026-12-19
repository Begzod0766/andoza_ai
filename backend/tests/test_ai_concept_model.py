"""ai_concept_sets: one row per «3 variantli dizayn» (spec 2026-12-18 «AI o'zi chizgan ilhom»)."""
from __future__ import annotations

from app.config import settings
from app.models import AiConceptSet


def test_table_shape():
    t = AiConceptSet.__table__
    assert t.name == "ai_concept_sets"
    for col in ("id", "user_id", "room_id", "prompt", "room_type", "status", "variants",
                "fallback_plan", "avoid", "retries", "created_at", "updated_at"):
        assert col in t.c, col
    fks = {fk.parent.name: fk for fk in t.foreign_keys}
    assert fks["user_id"].column.table.name == "users" and fks["user_id"].ondelete == "CASCADE"
    assert fks["room_id"].column.table.name == "rooms" and fks["room_id"].ondelete == "CASCADE"


def test_defaults():
    row = AiConceptSet(user_id=None, room_id=None, prompt="p")
    assert row.status == "running"
    assert row.variants == [] and row.avoid == [] and row.retries == {}


def test_settings_defaults():
    assert settings.AI_CONCEPT_DAILY_LIMIT == 5
    assert settings.AI_INSPIRATION_RETENTION_DAYS == 30
    assert settings.AI_IMAGE_QUALITY
    assert settings.AI_IMAGE_MODEL
