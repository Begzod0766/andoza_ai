"""materials: a shop's own building materials (ten categories, one column)

A shop can now add its plaster, putty, primer, tile adhesive, grout, waterproofing mastic and tape, glass
backsplash, screed mix and silicone from the app (2026-12-14, seller catalogue step 7); each category is
named as the estimate key it prices. A mix may say how much of its pack unit one m² takes
(`consumption_m2`). Additive. Postgres cannot drop an enum value, so the downgrade drops the column only.

Revision ID: 1786000072
Revises: 1786000071
Create Date: 2026-12-14 00:00:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "1786000072"
down_revision: Union[str, None] = "1786000071"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

NEW_CATEGORIES = ("suvoq", "shpatlyovka", "grunt", "plitka_yelimi", "zatirka", "gidro_mastika", "gidro_lenta",
                  "skinali", "styajka", "silikon")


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
    op.add_column("materials", sa.Column("consumption_m2", sa.Numeric(6, 3), nullable=True))


def downgrade() -> None:
    op.drop_column("materials", "consumption_m2")
