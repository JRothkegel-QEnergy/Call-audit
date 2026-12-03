"""Llamadas que Qubyt dejó dudosas: pasan a cumple o no cumple (Johannes, 2026-12-03). Sin IA.

Sin información del seguro para contrastar, no cumple. Lo demás (casi siempre errores de transcripción) cumple. Siguen
dudosas las que no se pudieron evaluar: respuesta ilegible o transcripción cortada. `raw_response` guarda lo que dijo
Qubyt.

Llamadas ya evaluadas: `python -m call_audit.doubts` muestra cuántas cambian y `--apply` las guarda.
"""

import sys
from collections import Counter

from sqlalchemy import select
from sqlalchemy.orm import Session

from call_audit.daily_report import cut_transcript
from call_audit.persistence.models import Case, ModelRun
from call_audit.rubric import Rubric

SHEET_CRITERIA = {2, 6, 28}  # los que se contrastan con la ficha del seguro (regla 13 del prompt)
NO_INFO = "Sin información del seguro para contrastar"


def settle(run: ModelRun, rubric: Rubric) -> bool:
    """Decide una corrida dudosa. False si no cambia."""
    if run.verdict != "uncertain" or run.error or not run.raw_response or cut_transcript(run):
        return False
    info = run.raw_response.get("informacion_seguro") or {}
    no_sheet = info.get("estado", "OK") != "OK"
    unsure = {f["criterionId"] for f in run.findings if f["verdict"] == "uncertain"}
    failed = {
        f["criterionId"]
        for f in run.findings
        if f["criterionId"] in unsure & SHEET_CRITERIA
        and (no_sheet or (f.get("comment") or "").lower().startswith(NO_INFO.lower()))
    }
    findings = [
        f | {"verdict": "non_compliant" if f["criterionId"] in failed else "compliant"}
        if f["criterionId"] in unsure
        else f
        for f in run.findings
    ]
    if no_sheet and not failed:
        # Ningún criterio quedó dudoso por la ficha: la falta va en el 2, la información del seguro.
        failed = {2}
        comment = f"{NO_INFO}: {info.get('comentario') or 'falta la ficha'}"
        missing = {"criterionId": 2, "verdict": "non_compliant", "confidence": 1.0, "evidence": None}
        findings = [f for f in findings if f["criterionId"] != 2] + [missing | {"comment": comment}]
        findings.sort(key=lambda f: f["criterionId"])
    run.findings = findings
    run.verdict = "non_compliant" if failed else "compliant"
    run.minor_only = bool(failed) and failed <= set(rubric.minor)
    run.applied_rule = (
        f"Rechaza: sin información del seguro en {', '.join(map(str, sorted(failed)))}"
        if failed
        else "Cumple: lo dudoso se toma como cumple"
    )
    return True


def settle_pending(session: Session, rubric: Rubric) -> Counter[str]:
    """Las del pipeline que nadie ha empezado a evaluar. Lo que ya vio una persona no cambia."""
    runs = session.scalars(
        select(ModelRun)
        .join(Case, ModelRun.case_id == Case.id)
        .where(
            Case.status == "pending",
            ModelRun.is_current,
            ModelRun.verdict == "uncertain",
            ModelRun.run_label.endswith("automático"),  # no las corridas con que se mide el prompt
        )
    ).all()
    return Counter(run.verdict for run in runs if settle(run, rubric))


if __name__ == "__main__":
    from call_audit.config import get_settings
    from call_audit.persistence.db import make_engine
    from call_audit.rubric import load_rubric

    settings = get_settings()
    with Session(make_engine(settings.database_url)) as db:
        changed = settle_pending(db, load_rubric(settings.rubric_path))
        print(f"Pasan a cumple: {changed['compliant']} · a no cumple: {changed['non_compliant']}")
        if "--apply" in sys.argv:
            db.commit()
            print("Guardadas.")
