"""versión del prompt activada sin prueba

Revision ID: 0018
Revises: 0017
Create Date: 2026-12-09 18:00:00

Marca las versiones que un admin activó sin probar
(docs/ux/admin-prompt-metrics/27-activar-sin-prueba.md §4).
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0018"
down_revision: str | Sequence[str] | None = "0017"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "prompt_versions",
        sa.Column("activated_without_test", sa.Boolean(), nullable=False, server_default=sa.false()),
    )


def downgrade() -> None:
    op.drop_column("prompt_versions", "activated_without_test")
