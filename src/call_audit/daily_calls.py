"""Llamadas diarias del Supervisor 2 (docs/ux/llamadas-diarias). Sin IA: lee el resultado de daily_report, el mismo del
reporte que recibe la empresa."""

from collections import Counter
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from call_audit.accounts import aware
from call_audit.api.serializers import typification_data
from call_audit.daily_report import QUBYT, CallResult, day_results
from call_audit.persistence.models import Case
from call_audit.rubric import Rubric

# Las llamadas anteriores fueron solo de calibración: el Supervisor 2 ve desde diciembre (Johannes, 2026-12-11).
FIRST_DAY = "2026-12-01"
DAYS_PER_PAGE = 30
CALLS_PER_PAGE = 50
SORTS = {
    "call": lambda r: r["callId"],
    "type": lambda r: ((r["typification"] or {}).get("outcome") or "", r["callId"]),
    "verdict": lambda r: (r["verdict"] or "", r["callId"]),
    "rejected": lambda r: (len(r["rejected"]), r["callId"]),
}


def summary(results: list[CallResult]) -> dict[str, int]:
    count = Counter(r.verdict for r in results)
    evaluated = sum(r.reviewed for r in results)
    return {
        "calls": len(results),
        "rejected": count["non_compliant"],
        "approved": count["compliant"],
        "noResult": count[None],
        "evaluated": evaluated,
        "notEvaluated": len(results) - evaluated,
    }


def days(session: Session, company_id: str, rubric: Rubric, page: int) -> dict[str, Any]:
    """Días con llamadas, del más reciente al más antiguo. Solo se calculan los de la página."""
    dates = select(Case.call_date).where(Case.company_id == company_id, Case.call_date >= FIRST_DAY).distinct()
    total = session.scalar(select(func.count()).select_from(dates.subquery())) or 0
    shown = session.scalars(
        dates.order_by(Case.call_date.desc()).limit(DAYS_PER_PAGE).offset((page - 1) * DAYS_PER_PAGE)
    )
    rows = [{"date": day} | summary(day_results(session, company_id, day, rubric)) for day in shown.all()]
    return {"total": total, "pageSize": DAYS_PER_PAGE, "rows": rows}


def evaluated_by(result: CallResult) -> str | None:
    """De quién son los criterios: la última persona que la evaluó o Qubyt. Calibrar un criterio suelto no basta."""
    if result.verdict is None:
        return None
    return result.evaluator if result.reviewed else QUBYT


def matches(row: dict, filters: dict[str, Any]) -> bool:
    evaluation = filters.get("evaluation")
    return (
        (not filters.get("call") or row["callId"].startswith(filters["call"]))
        and (filters.get("type") is None or ((row["typification"] or {}).get("outcome") or "") == filters["type"])
        and (not filters.get("verdict") or (row["verdict"] or "none") == filters["verdict"])
        and (not filters.get("criterion") or filters["criterion"] in row["rejected"])
        and (evaluation != "evaluated" or row["evaluated"])
        and (evaluation != "not_evaluated" or not row["evaluated"])
        and (evaluation != "modified" or row["modified"])
    )


def day_calls(
    session: Session,
    company_id: str,
    day: str,
    rubric: Rubric,
    filters: dict[str, Any],
    sort: str = "call",
    desc: bool = False,
    page: int = 1,
) -> dict[str, Any]:
    results = day_results(session, company_id, day, rubric) if day >= FIRST_DAY else []
    info = {
        call_id: (case_id, typification_data(metadata))
        for case_id, call_id, metadata in session.execute(
            select(Case.id, Case.call_id, Case.call_metadata).where(
                Case.company_id == company_id, Case.call_date == day
            )
        )
    }
    rows = [
        {
            "caseId": info[r.call_id][0],
            "callId": r.call_id,
            "callDate": day,
            "typification": info[r.call_id][1],
            "verdict": r.verdict,
            "rejected": r.rejected if r.verdict else [],
            "approved": [cid for cid in sorted(rubric.criteria) if cid not in r.rejected] if r.verdict else [],
            "evaluated": r.reviewed,
            "evaluatedBy": evaluated_by(r),
            "modified": r.modified,
        }
        for r in results
    ]
    shown = sorted((r for r in rows if matches(r, filters)), key=SORTS[sort], reverse=desc)
    start = (page - 1) * CALLS_PER_PAGE
    return {
        "date": day,
        "summary": summary(results),
        "types": sorted({(r["typification"] or {}).get("outcome") or "" for r in rows}),
        "rejectedCriteria": sorted({cid for r in rows for cid in r["rejected"]}),
        "total": len(shown),
        "pageSize": CALLS_PER_PAGE,
        "rows": shown[start : start + CALLS_PER_PAGE],
    }


def current(result: CallResult) -> dict[str, Any]:
    """Punto de partida del supervisor en la llamada: el resultado vigente y quién lo cambió."""
    return {
        "verdict": result.verdict,
        "criteria": result.criteria,
        "qubyt": result.qubyt,
        "history": result.history,
        "evaluated": result.reviewed,
        "evaluatedBy": evaluated_by(result),
        "decidedAt": aware(result.decided_at).isoformat() if result.decided_at else None,
    }
