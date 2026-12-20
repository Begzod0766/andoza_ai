"""estimates: how a saved estimate was priced

A saved estimate now keeps what the user saw (market prices included), so it also keeps where its
prices came from, when, and the dollar rate it was converted at (external review item 03, 13).
Additive: one nullable JSONB column; existing rows get NULL and render as before. No backfill.

Revision ID: 1786000079
Revises: 1786000078
Create Date: 2026-12-20 00:00:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "1786000079"
down_revision: Union[str, None] = "1786000078"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "estimates",
        sa.Column(
            "meta",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=True,
            comment="Pricing provenance: price mode, date, market lookup and USD rate",
        ),
    )


def downgrade() -> None:
    op.drop_column("estimates", "meta")
