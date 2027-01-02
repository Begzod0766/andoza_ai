"""Link a private 3D model to the furniture project it was made in (/mebel → the 3D Studio)."""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "1786000090"
down_revision = "1786000089"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("user_models", sa.Column("mebel_project_id", postgresql.UUID(as_uuid=True), nullable=True))
    op.add_column("user_models", sa.Column("mebel_part", sa.String(8), nullable=True))
    op.add_column("user_models", sa.Column("mebel_state_key", sa.String(64), nullable=True))
    op.add_column("user_models", sa.Column("version", sa.Integer(), nullable=False, server_default="1"))
    for flag in ("is_empty", "price_incomplete", "has_base"):
        op.add_column("user_models", sa.Column(flag, sa.Boolean(), nullable=False, server_default=sa.false()))
    op.create_foreign_key("fk_user_models_mebel_project", "user_models", "furniture_projects",
                          ["mebel_project_id"], ["id"], ondelete="SET NULL")
    op.create_check_constraint("ck_user_models_mebel_part", "user_models", "mebel_part IN ('floor', 'wall')")
    # One row per half of a project. Its leading column also serves the ON DELETE SET NULL above.
    op.create_index("uq_user_models_mebel_part", "user_models", ["mebel_project_id", "mebel_part"], unique=True)


def downgrade() -> None:
    # A tombstone has no file. Older versions require every listed model to
    # have one, so remove only these vacant slots before dropping the flag.
    op.execute("DELETE FROM user_models WHERE is_empty IS TRUE")
    op.drop_index("uq_user_models_mebel_part", table_name="user_models")
    op.drop_constraint("ck_user_models_mebel_part", "user_models", type_="check")
    op.drop_constraint("fk_user_models_mebel_project", "user_models", type_="foreignkey")
    for column in ("has_base", "price_incomplete", "is_empty", "version", "mebel_state_key", "mebel_part",
                   "mebel_project_id"):
        op.drop_column("user_models", column)
