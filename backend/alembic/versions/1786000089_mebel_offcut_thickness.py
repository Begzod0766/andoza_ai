"""Keep a mebel offcut's thickness to 0.1 mm: HDF is sold in 2.5 mm too."""
import sqlalchemy as sa
from alembic import op

revision = "1786000089"
down_revision = "1786000088"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column("mebel_offcuts", "thickness", existing_type=sa.Integer(), type_=sa.Numeric(4, 1),
                    existing_nullable=False, postgresql_using="thickness::numeric(4,1)")


def downgrade() -> None:
    # 2.5 mm has no whole number: it becomes 3
    op.alter_column("mebel_offcuts", "thickness", existing_type=sa.Numeric(4, 1), type_=sa.Integer(),
                    existing_nullable=False, postgresql_using="round(thickness)::integer")
