"""auditor a evaluador

Revision ID: 0011
Revises: 0010
Create Date: 2026-11-30 10:00:00

El actor «auditor» pasa a llamarse «evaluador» (en código, `evaluator`): se renombran las columnas reviews.auditor_id y
cases.assigned_auditor_id, el rol de los usuarios, la referencia de la foto de calidad y las claves o valores tipo enum
guardados en columnas JSON (causa «auditor», calibrate_auditor, auditorId...). La excepción es «quién tiene más razón»
(who_is_right), que es un valor en español del esquema del prompt de análisis: ahí «auditor» pasa a «evaluador».
El texto libre de las columnas JSON (comentarios, salidas del modelo) no se toca.
"""

import re
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0011"
down_revision: str | Sequence[str] | None = "0010"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

COLUMNS = [("reviews", "auditor_id", "evaluator_id"), ("cases", "assigned_auditor_id", "assigned_evaluator_id")]
WHO_KEYS = {"who_is_right", "whoIsRight", "byWhoIsRight"}
_ENUM = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")


def _to_evaluator(s: str) -> str:
    return s.replace("AUDITOR", "EVALUATOR").replace("Auditor", "Evaluator").replace("auditor", "evaluator")


def _walk(value, fn, who_from: str, who_to: str, in_who: bool = False):
    """Aplica fn a las claves y a los valores tipo enum (una sola palabra); el texto libre queda igual."""
    if isinstance(value, dict):
        out = {}
        for k, v in value.items():
            if in_who and k == who_from:
                nk = who_to
            else:
                nk = fn(k) if isinstance(k, str) else k
            out[nk] = _walk(v, fn, who_from, who_to, k in WHO_KEYS)
        return out
    if isinstance(value, list):
        return [_walk(v, fn, who_from, who_to) for v in value]
    if isinstance(value, str) and _ENUM.match(value):
        if in_who:
            return who_to if value == who_from else value
        return fn(value)
    return value


def _rewrite_json(fn, who_from: str, who_to: str) -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    for table in inspector.get_table_names():
        if table == "alembic_version":
            continue
        cols = inspector.get_columns(table)
        json_cols = [c["name"] for c in cols if isinstance(c["type"], sa.JSON)]
        pk = inspector.get_pk_constraint(table).get("constrained_columns") or []
        if not json_cols or not pk:
            continue
        t = sa.table(table, *[sa.column(c) for c in pk], *[sa.column(c, sa.JSON) for c in json_cols])
        for row in bind.execute(sa.select(t)).mappings():
            changes = {}
            for c in json_cols:
                if row[c] is None:
                    continue
                new = _walk(row[c], fn, who_from, who_to)
                if new != row[c]:
                    changes[c] = new
            if changes:
                where = sa.and_(*[t.c[k] == row[k] for k in pk])
                bind.execute(sa.update(t).where(where).values(**changes))


def _has(table: str) -> bool:
    return sa.inspect(op.get_bind()).has_table(table)


def upgrade() -> None:
    for table, old, new in COLUMNS:
        with op.batch_alter_table(table) as batch:
            batch.alter_column(old, new_column_name=new)
    op.execute("UPDATE users SET role = 'evaluator' WHERE role = 'auditor'")
    if _has("analysis_snapshot_calls"):
        op.execute("UPDATE analysis_snapshot_calls SET reference = 'evaluator' WHERE reference = 'auditor'")
    _rewrite_json(_to_evaluator, "auditor", "evaluador")


def downgrade() -> None:
    # Las claves y valores JSON no se revierten: «evaluator» ya existía antes (evaluador de la planilla, causa de la
    # v1.0.0) y no se puede distinguir cuál venía de «auditor».
    if _has("analysis_snapshot_calls"):
        op.execute("UPDATE analysis_snapshot_calls SET reference = 'auditor' WHERE reference = 'evaluator'")
    op.execute("UPDATE users SET role = 'auditor' WHERE role = 'evaluator'")
    for table, old, new in COLUMNS:
        with op.batch_alter_table(table) as batch:
            batch.alter_column(new, new_column_name=old)
