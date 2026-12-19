"""wallpapers: rapport_cm, the pattern's repeat height

A shop's roll wallpaper may give how tall one repeat of its pattern is (rapport, cm), so the
Studio repeats the photo down the wall at that height (2026-12-13). Optional; null keeps the
old repeat (the photo's own aspect across one roll width). Additive; downgrade drops it.

Revision ID: 1786000064
Revises: 1786000063
Create Date: 2026-12-13 00:00:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "1786000064"
down_revision: Union[str, None] = "1786000063"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("wallpapers", sa.Column("rapport_cm", sa.Numeric(6, 1), nullable=True, comment="Pattern repeat height in cm"))


def downgrade() -> None:
    op.drop_column("wallpapers", "rapport_cm")
