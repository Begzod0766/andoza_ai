"""room_scan_usage: one row per LiDAR scan upload with its mode (simple | real)

The app now asks before a scan: «Oddiy» (size, walls, doors, windows; no frames, no
AI) or «Real» (frames + AI finish analysis). Real scans will later be free once,
then need a subscription; this ledger outlives the rooms (re-scan dedupe deletes
the earlier room), so it has no foreign key to rooms. No back-fill.

Revision ID: 1786000062
Revises: 1786000061
Create Date: 2026-12-12 00:00:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "1786000062"
down_revision: Union[str, None] = "1786000061"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "room_scan_usage",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("user_id", postgresql.UUID(as_uuid=True),
                  sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("room_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("mode", sa.String(length=10), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True),
                  server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("mode IN ('simple', 'real')", name="ck_room_scan_usage_mode"),
    )
    op.create_index("ix_room_scan_usage_user_mode", "room_scan_usage", ["user_id", "mode"])


def downgrade() -> None:
    op.drop_table("room_scan_usage")
