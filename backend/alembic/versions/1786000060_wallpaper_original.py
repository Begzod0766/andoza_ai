"""wallpapers.original_storage_key: the seller's photo before cleanup

A seller may save the cleaned version of their wallpaper photo (even light,
tamed glare, tileable edges; app/services/wallpaper_cleanup.py). The photo
they started from is kept beside it. Nullable: older rows have none.

Revision ID: 1786000060
Revises: 1786000059
Create Date: 2026-12-09 00:00:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "1786000060"
down_revision: Union[str, None] = "1786000059"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("wallpapers", sa.Column("original_storage_key", sa.String(length=255), nullable=True))


def downgrade() -> None:
    op.drop_column("wallpapers", "original_storage_key")
