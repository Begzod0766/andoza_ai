"""waitlist: «Korobka smetasi» visits and signups

Two new tables for the /smeta waitlist test (spec 2026-12-04-smeta-navbat-design).
Nothing existing changes.

Revision ID: 1786000055
Revises: 1786000054
Create Date: 2026-12-04 00:00:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "1786000055"
down_revision: Union[str, None] = "1786000054"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "waitlist_visits",
        sa.Column("visitor_id", sa.String(36), primary_key=True),
        sa.Column("variant", sa.String(1), nullable=False),
        sa.Column("utm_source", sa.String(40), nullable=True),
        sa.Column("language", sa.String(2), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("variant IN ('a', 'b')", name="ck_waitlist_visits_variant"),
    )
    op.create_table(
        "waitlist_signups",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("contact", sa.String(40), nullable=False, unique=True),
        sa.Column("contact_kind", sa.String(10), nullable=False),
        sa.Column("variant", sa.String(1), nullable=False),
        sa.Column("price_uzs", sa.Integer(), nullable=False),
        sa.Column("language", sa.String(2), nullable=False),
        sa.Column("utm_source", sa.String(40), nullable=True),
        sa.Column("apartment_state", sa.String(10), nullable=True),
        sa.Column("from_abroad", sa.Boolean(), nullable=True),
        sa.Column("visitor_id", sa.String(36), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("variant IN ('a', 'b')", name="ck_waitlist_signups_variant"),
        sa.CheckConstraint("contact_kind IN ('phone', 'telegram')", name="ck_waitlist_signups_kind"),
        sa.CheckConstraint(
            "apartment_state IS NULL OR apartment_state IN ('korobka', 'secondary')",
            name="ck_waitlist_signups_apartment",
        ),
    )


def downgrade() -> None:
    op.drop_table("waitlist_signups")
    op.drop_table("waitlist_visits")
