"""prueba de una versión del prompt sobre un día de llamadas

Revision ID: 0017
Revises: 0016
Create Date: 2026-12-07 18:00:00

La prueba sobre un día y la evaluación al activar de lo que no estaba en ella
(docs/ux/admin-prompt-metrics/26-prueba-sobre-un-dia-especificacion.md §7.1).
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0017"
down_revision: str | Sequence[str] | None = "0016"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("prompt_evaluations", sa.Column("day", sa.String(10), nullable=True))
    op.add_column("prompt_evaluations", sa.Column("source_evaluation_id", sa.String(32), nullable=True))


def downgrade() -> None:
    op.drop_column("prompt_evaluations", "source_evaluation_id")
    op.drop_column("prompt_evaluations", "day")
