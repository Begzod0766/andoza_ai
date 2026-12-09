"""user_events: PII-free Studio (web) action events

Named actions (studio_opened, item_placed, ...) with a random per-tab session
id, an optional user id and a small whitelisted props object (spec
2026-12-09-studio-user-events-design). Rows live 90 days (beat task
cleanup_user_events).

Revision ID: 1786000059
Revises: 1786000058
Create Date: 2026-12-09 00:00:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "1786000059"
down_revision: Union[str, None] = "1786000058"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "user_events",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("session_id", sa.String(length=64), nullable=False),
        sa.Column("name", sa.String(length=40), nullable=False),
        sa.Column("platform", sa.String(length=10), nullable=False),
        sa.Column("props", postgresql.JSONB(), server_default=sa.text("'{}'::jsonb"), nullable=False),
    )
    op.create_index("ix_user_events_created_at", "user_events", ["created_at"])
    op.create_index("ix_user_events_name_created", "user_events", ["name", "created_at"])
    op.create_index(
        "ix_user_events_user_created", "user_events", ["user_id", "created_at"],
        postgresql_where=sa.text("user_id IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_table("user_events")
