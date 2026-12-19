"""materials: a shop's own plumbing parts (six categories, one column)

A shop can now add its plumbing parts from the app (2026-12-14, seller catalogue step 5): mixers
(`smesitel`), traps and drains (`sifon`), towel rails (`sochiq_quritgich`), water heaters
(`boyler`), WC frames (`installyatsiya`) and taps, hoses and the water-inlet parts
(`santex_qism`). The variant the seller picks is the row's `smeta_key`. A water heater keeps its
tank (`volume_l`). Additive. Postgres cannot drop an enum value, so the downgrade drops the
column and leaves the values.

Revision ID: 1786000070
Revises: 1786000069
Create Date: 2026-12-14 00:00:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "1786000070"
down_revision: Union[str, None] = "1786000069"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

NEW_CATEGORIES = ("smesitel", "sifon", "sochiq_quritgich", "boyler", "installyatsiya", "santex_qism")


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
    op.add_column("materials", sa.Column("volume_l", sa.Integer(), nullable=True))


def downgrade() -> None:
    op.drop_column("materials", "volume_l")
