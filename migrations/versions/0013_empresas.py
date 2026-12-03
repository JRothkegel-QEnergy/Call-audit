"""empresas

Revision ID: 0013
Revises: 0012
Create Date: 2026-12-02 12:00:00

Entidad empresa (`companies`, por ahora solo nombre): agrupa audios (`cases.company_id`) y usuarios no admin
(`users.company_id`). Crea S4P, le asigna todos los casos existentes (todos llegaron por la cuenta SFTP de S4P) y los
usuarios no admin con correo @s4p.cl. Un usuario no admin sin empresa no ve ningún caso.
"""

import uuid
from collections.abc import Sequence
from datetime import UTC, datetime

import sqlalchemy as sa
from alembic import op

revision: str = "0013"
down_revision: str | Sequence[str] | None = "0012"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

S4P = "S4P"
S4P_DOMAIN = "@s4p.cl"


def upgrade() -> None:
    companies = op.create_table(
        "companies",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("name", sa.String(200), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    for table in ("users", "cases"):
        with op.batch_alter_table(table) as batch:
            batch.add_column(sa.Column("company_id", sa.String(32), nullable=True))
            batch.create_foreign_key(f"fk_{table}_company_id", "companies", ["company_id"], ["id"])
            batch.create_index(f"ix_{table}_company_id", ["company_id"])

    s4p_id = uuid.uuid4().hex
    op.bulk_insert(companies, [{"id": s4p_id, "name": S4P, "created_at": datetime.now(UTC)}])
    bind = op.get_bind()
    bind.execute(sa.text("UPDATE cases SET company_id = :id"), {"id": s4p_id})
    bind.execute(
        sa.text("UPDATE users SET company_id = :id WHERE role <> 'qubico_admin' AND lower(email) LIKE :domain"),
        {"id": s4p_id, "domain": f"%{S4P_DOMAIN}"},
    )


def downgrade() -> None:
    for table in ("cases", "users"):
        with op.batch_alter_table(table) as batch:
            batch.drop_index(f"ix_{table}_company_id")
            batch.drop_constraint(f"fk_{table}_company_id", type_="foreignkey")
            batch.drop_column("company_id")
    op.drop_table("companies")
