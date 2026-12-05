"""request_logs: one row per /api/ request

Route template, status, duration, user and a short client tag for the admin
«So'rovlar jurnali» page (spec 2026-12-05-sorovlar-jurnali-design). No body,
query values, tokens, phone or email; the IP only as a daily-salted hash.
Rows live 14 days (beat task cleanup_request_logs). ~300 B a row with its
indexes: 50 000 requests a day is ~210 MB at 14 days.

Revision ID: 1786000057
Revises: 1786000056
Create Date: 2026-12-05 00:00:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "1786000057"
down_revision: Union[str, None] = "1786000056"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "request_logs",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("method", sa.String(length=8), nullable=False),
        sa.Column("route", sa.String(length=200), nullable=False),
        sa.Column("status", sa.SmallInteger(), nullable=False),
        sa.Column("duration_ms", sa.Integer(), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("request_id", sa.String(length=32), nullable=False),
        sa.Column("response_bytes", sa.Integer(), nullable=True),
        sa.Column("platform", sa.String(length=10), nullable=False),
        sa.Column("client", sa.String(length=40), nullable=True),
        sa.Column("app_version", sa.String(length=20), nullable=True),
        sa.Column("ip_hash", sa.String(length=16), nullable=True),
        sa.Column("error_type", sa.String(length=80), nullable=True),
        sa.Column("error_message", sa.String(length=300), nullable=True),
    )
    op.create_index("ix_request_logs_created_at", "request_logs", ["created_at"])
    op.create_index("ix_request_logs_status_created", "request_logs", ["status", "created_at"])
    op.create_index("ix_request_logs_route_created", "request_logs", ["route", "created_at"])
    op.create_index(
        "ix_request_logs_user_created", "request_logs", ["user_id", "created_at"],
        postgresql_where=sa.text("user_id IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_table("request_logs")
