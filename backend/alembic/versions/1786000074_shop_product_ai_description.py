"""wallpapers, materials: a short description of the product for the AI designer

The AI room design picks real seller wallpapers and floor products by a stored description
(spec 2026-12-18 «AI design picks real shop products»): its dominant colours (from the picture),
a pattern kind (one vision call, opt-in) and a light/mid/dark tone. All nullable: an undescribed
product is still offered, by name only. Additive.

Revision ID: 1786000074
Revises: 1786000073
Create Date: 2026-12-18 00:00:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ARRAY

revision: str = "1786000074"
down_revision: Union[str, None] = "1786000073"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_TABLES = ("wallpapers", "materials")


def upgrade() -> None:
    for table in _TABLES:
        op.add_column(table, sa.Column("ai_colors", ARRAY(sa.String(7)), nullable=True))
        op.add_column(table, sa.Column("ai_pattern", sa.String(16), nullable=True))
        op.add_column(table, sa.Column("ai_tone", sa.String(8), nullable=True))
        op.add_column(table, sa.Column("ai_described_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    for table in _TABLES:
        for column in ("ai_described_at", "ai_tone", "ai_pattern", "ai_colors"):
            op.drop_column(table, column)
