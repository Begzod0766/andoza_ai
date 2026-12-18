"""ai_concept_sets: the AI design's three variants with the pictures it drew

Spec 2026-12-18 «AI o'zi chizgan ilhom va 3 ta variant»: one row per three-variant design, written
by the Celery task as each variant is ready and polled by the studio. Kept 30 days. Additive.

Revision ID: 1786000075
Revises: 1786000074
Create Date: 2026-12-19 00:00:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB, UUID

revision: str = "1786000075"
down_revision: Union[str, None] = "1786000074"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "ai_concept_sets",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("user_id", UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("room_id", UUID(as_uuid=True), sa.ForeignKey("rooms.id", ondelete="CASCADE"), nullable=False),
        sa.Column("prompt", sa.Text(), nullable=False),
        sa.Column("room_type", sa.String(20), nullable=True),
        sa.Column("status", sa.String(12), nullable=False, server_default="running"),
        sa.Column("variants", JSONB(), nullable=False, server_default="[]"),
        sa.Column("fallback_plan", JSONB(), nullable=True),
        sa.Column("avoid", JSONB(), nullable=False, server_default="[]"),
        sa.Column("retries", JSONB(), nullable=False, server_default="{}"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_ai_concept_sets_user_id", "ai_concept_sets", ["user_id"])
    op.create_index("ix_ai_concept_sets_room_created", "ai_concept_sets", ["room_id", "created_at"])


def downgrade() -> None:
    op.drop_index("ix_ai_concept_sets_room_created", table_name="ai_concept_sets")
    op.drop_index("ix_ai_concept_sets_user_id", table_name="ai_concept_sets")
    op.drop_table("ai_concept_sets")
