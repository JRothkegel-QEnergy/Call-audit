"""Cita del audio para los criterios dudosos que Qubyt deja sin cita. Sin IA: sale de su respuesta y la transcripción.

Pasa cuando la llamada o la transcripción se corta (se cita lo último que se alcanza a oír) y cuando no hay ficha del
seguro para contrastar (se cita lo que el ejecutivo dijo del seguro y no se pudo verificar).

Evaluaciones ya guardadas: `python -m call_audit.evidence` muestra cuántas cambian y `--apply` las guarda.
"""

import re
import sys

from sqlalchemy import select
from sqlalchemy.orm import Session

from call_audit.persistence.models import Case, ModelRun

CUT = re.compile(r"\b(se (cort|interrump)|(llamada|transcripción) (cortada|interrumpida))", re.IGNORECASE)


def quote_turn(turn: dict) -> dict:
    return {"quote": turn["text"], "startMs": turn["startMs"], "endMs": turn["endMs"], "quoteValidated": True}


def claim_turn(audit: dict, turns: list[dict]) -> dict | None:
    """Turno del ejecutivo con la primera afirmación sobre el seguro; antes, las que no se pudieron verificar."""
    claims = audit.get("afirmaciones_producto") or []
    for claim in sorted(claims, key=lambda c: c.get("verificacion") != "NO_VERIFICABLE"):
        at = re.fullmatch(r"(\d+):(\d\d)", str(claim.get("t") or ""))
        if at is None:
            continue
        # La marca viene en segundos enteros: el turno puede partir unas décimas después.
        limit = (int(at[1]) * 60 + int(at[2])) * 1000 + 999
        before = [t for t in turns if t["speaker"] == "agent" and t["startMs"] <= limit]
        if before:
            return before[-1]
    return None


def with_evidence(findings: list[dict], audit: dict | None, turns: list[dict]) -> list[dict]:
    if not audit or not turns:
        return findings
    out = []
    for f in findings:
        if f["verdict"] == "uncertain" and not f.get("evidence"):
            turn = turns[-1] if CUT.search(f.get("comment") or "") else claim_turn(audit, turns)
            if turn:
                f = f | {"evidence": quote_turn(turn)}
        out.append(f)
    return out


def backfill(session: Session) -> int:
    changed = 0
    for run, case in session.execute(select(ModelRun, Case).join(Case, ModelRun.case_id == Case.id)):
        findings = with_evidence(run.findings or [], run.raw_response, case.transcript or [])
        if findings != (run.findings or []):
            run.findings = findings
            changed += 1
    return changed


if __name__ == "__main__":
    from call_audit.config import get_settings
    from call_audit.persistence.db import make_engine

    with Session(make_engine(get_settings().database_url)) as db:
        print(f"Evaluaciones con citas nuevas: {backfill(db)}")
        if "--apply" in sys.argv:
            db.commit()
            print("Guardadas.")
