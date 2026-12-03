"""subida de reportes diarios al SFTP

Revision ID: 0015
Revises: 0014
Create Date: 2026-12-03 18:00:00

Cuándo y quién subió cada versión del reporte al SFTP de la empresa.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0015"
down_revision: str | Sequence[str] | None = "0014"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("daily_reports") as table:
        table.add_column(sa.Column("uploaded_at", sa.DateTime(timezone=True)))
        table.add_column(sa.Column("uploaded_by_id", sa.String(32)))
        table.create_foreign_key("fk_daily_reports_uploaded_by", "users", ["uploaded_by_id"], ["id"])


def downgrade() -> None:
    with op.batch_alter_table("daily_reports") as table:
        table.drop_constraint("fk_daily_reports_uploaded_by", type_="foreignkey")
        table.drop_column("uploaded_by_id")
        table.drop_column("uploaded_at")
