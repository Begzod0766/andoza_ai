"""furniture.attribution: who made a 3-D model and under which licence

A nullable JSONB column, filled only for models whose licence asks for credit
(CC BY 4.0 from Sketchfab, app/seed_cc_by_models.py): {"title", "author",
"source_url", "license", "license_url"}. The public /mualliflar page lists them
(GET /api/v1/model-credits). Adding a nullable column without a default is a
catalogue-only change in PostgreSQL: no table rewrite, every row stays as it is.

Revision ID: 1786000058
Revises: 1786000057
Create Date: 2026-12-06 00:00:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "1786000058"
down_revision: Union[str, None] = "1786000057"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "furniture",
        sa.Column(
            "attribution",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=True,
            comment="Credit the model's licence requires (CC BY): title, author, source_url, "
                    "license, license_url; null when none is needed",
        ),
    )


def downgrade() -> None:
    op.drop_column("furniture", "attribution")
