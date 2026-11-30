"""quita el permiso view_model_io

Revision ID: 0011
Revises: 0010
Create Date: 2026-11-23 18:00:00

docs/ux/call-audit/21-qubyt-sin-prompt-no-admin.md: el modelo y el prompt solo los ve Qubico, así que el permiso
`view_model_io` (D-22) desaparece. Se borra de las cuentas que lo tenían para que no quede un valor que la API ya no
acepta al editar permisos.
"""

import json
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0011"
down_revision: str | Sequence[str] | None = "0010"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

REMOVED = "view_model_io"


def upgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT id, permissions FROM users")).fetchall()
    for user_id, raw in rows:
        perms = json.loads(raw) if isinstance(raw, str) else (raw or [])
        if REMOVED not in perms:
            continue
        kept = [p for p in perms if p != REMOVED]
        update = sa.text("UPDATE users SET permissions = :p WHERE id = :id").bindparams(
            sa.bindparam("p", type_=sa.JSON)
        )
        bind.execute(update, {"p": kept, "id": user_id})


def downgrade() -> None:
    # No se puede saber quién tenía el permiso; Qubico lo vuelve a dar a mano si hiciera falta.
    pass
