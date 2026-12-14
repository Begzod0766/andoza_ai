"""materials: a shop's own skirting boards and radiators (two categories, three columns)

A shop can now add its skirting boards (`plintus`) and radiators (`radiator`) from the app
(2026-12-14, seller catalogue step 6). Both keep their body (`body_material`); a sectional radiator
its sections as the piece is sold (`sections`) and either radiator its heat output (`heat_w`, W).
Additive. Postgres cannot drop an enum value, so the downgrade drops the columns and leaves the values.

Revision ID: 1786000071
Revises: 1786000070
Create Date: 2026-12-14 00:00:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "1786000071"
down_revision: Union[str, None] = "1786000070"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

NEW_CATEGORIES = ("plintus", "radiator")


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
    op.add_column("materials", sa.Column("body_material", sa.String(length=16), nullable=True))
    op.add_column("materials", sa.Column("sections", sa.Integer(), nullable=True))
    op.add_column("materials", sa.Column("heat_w", sa.Integer(), nullable=True))


def downgrade() -> None:
    op.drop_column("materials", "heat_w")
    op.drop_column("materials", "sections")
    op.drop_column("materials", "body_material")
