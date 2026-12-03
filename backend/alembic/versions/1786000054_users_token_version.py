"""users: token_version

Every token carries the user's `token_version` as `tv`; raising it ends all
tokens issued before (password reset by SMS, phone change). Existing rows
start at 0, and tokens without `tv` count as 0, so nobody is signed out by
this migration.

Revision ID: 1786000054
Revises: 1786000053
Create Date: 2026-12-03 00:00:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "1786000054"
down_revision: Union[str, None] = "1786000053"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("token_version", sa.Integer(), server_default="0", nullable=False),
    )


def downgrade() -> None:
    op.drop_column("users", "token_version")
