"""orders: idempotency key and payment status

External review 2026-12-20, items 06 and 10. A retried checkout sends the same key, so one buyer
gets one order per key (unique on user_id + idempotency_key; NULL for older clients and existing
rows, which never collide). There is no online payment: payment_status records money the courier
took on delivery, set by the shop. Additive: existing orders become 'unpaid' via the server
default; no backfill.

Revision ID: 1786000079
Revises: 1786000078
Create Date: 2026-12-20 00:00:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "1786000079"
down_revision: Union[str, None] = "1786000078"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "orders",
        sa.Column("payment_status", sa.String(length=20), nullable=False, server_default="unpaid"),
    )
    op.add_column("orders", sa.Column("idempotency_key", postgresql.UUID(as_uuid=True), nullable=True))
    op.add_column("orders", sa.Column("request_fingerprint", sa.String(length=64), nullable=True))
    op.create_unique_constraint(
        "uq_orders_user_idempotency_key", "orders", ["user_id", "idempotency_key"]
    )


def downgrade() -> None:
    op.drop_constraint("uq_orders_user_idempotency_key", "orders", type_="unique")
    op.drop_column("orders", "request_fingerprint")
    op.drop_column("orders", "idempotency_key")
    op.drop_column("orders", "payment_status")
