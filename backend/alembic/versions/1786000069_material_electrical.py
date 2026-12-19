"""materials: a shop's own electrical products (five categories, two columns)

A shop can now add its electrical goods from the app (2026-12-14, seller catalogue step 4):
sockets (`rozetka`), switches (`vyklyuchatel`), cable (`kabel`), distribution panels (`shchit`)
and light fixtures (`chiroq`). The variant the seller picks is the row's `smeta_key`. A cable
keeps its cross-section (`cable_mm2`) and a panel its module count (`panel_modules`). Additive.
Postgres cannot drop an enum value, so the downgrade drops the columns and leaves the values.

Revision ID: 1786000069
Revises: 1786000068
Create Date: 2026-12-14 00:00:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "1786000069"
down_revision: Union[str, None] = "1786000068"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

NEW_CATEGORIES = ("rozetka", "vyklyuchatel", "kabel", "shchit", "chiroq")


def upgrade() -> None:
    bind = op.get_bind()
    statements = [sa.text(f"ALTER TYPE material_category ADD VALUE IF NOT EXISTS '{v}'") for v in NEW_CATEGORIES]
    if bind.dialect.server_version_info >= (12,):
        for stmt in statements:
            bind.execute(stmt)
    else:
        with bind.engine.connect() as conn:
            conn = conn.execution_options(isolation_level="AUTOCOMMIT")
            for stmt in statements:
                conn.execute(stmt)
    op.add_column("materials", sa.Column("cable_mm2", sa.Numeric(3, 1), nullable=True))
    op.add_column("materials", sa.Column("panel_modules", sa.Integer(), nullable=True))


def downgrade() -> None:
    op.drop_column("materials", "panel_modules")
    op.drop_column("materials", "cable_mm2")
