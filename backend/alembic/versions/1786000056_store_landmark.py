"""stores: landmark

A shop application asks for a landmark next to the address ("metro yonida"),
what people in Tashkent give instead of a house number. Nullable: every
existing shop has none until its owner enters one, and an older app that
never sends it keeps working.

Revision ID: 1786000056
Revises: 1786000055
Create Date: 2026-12-04 00:00:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "1786000056"
down_revision: Union[str, None] = "1786000055"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("stores", sa.Column("landmark", sa.String(length=120), nullable=True,
                                      comment="A short hint next to the address, e.g. 'metro yonida'"))


def downgrade() -> None:
    op.drop_column("stores", "landmark")
