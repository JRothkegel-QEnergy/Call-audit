"""Llamadas dudosas: sin información del seguro no cumplen; las demás cumplen."""

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from call_audit.config import get_settings
from call_audit.doubts import settle, settle_pending
from call_audit.persistence.models import Case, ModelRun
from call_audit.rubric import load_rubric

RUBRIC = load_rubric(get_settings().rubric_path)


def doubtful(criteria: dict[int, str], info: str = "OK") -> ModelRun:
    findings = [{"criterionId": c, "verdict": "uncertain", "comment": text} for c, text in criteria.items()]
    raw = {"informacion_seguro": {"estado": info, "comentario": "Falta la ficha del AP Full"}}
    return ModelRun(verdict="uncertain", findings=findings, raw_response=raw, applied_rule="Dudosa")


@pytest.mark.parametrize(
    ("run", "verdict", "failed"),
    [
        (doubtful({13: "Dijo 389 y no 0389"}), "compliant", []),
        (doubtful({6: "La respuesta es ambigua"}), "compliant", []),
        (doubtful({13: "La llamada se corta a los 07:17"}), "compliant", []),
        (doubtful({2: "Falta su ficha", 33: "Hay un hueco sin transcribir"}, "SIN_FICHA"), "non_compliant", [2]),
        (doubtful({6: "Sin información del seguro para contrastar: …"}), "non_compliant", [6]),
        (doubtful({}, "NO_CORRESPONDE"), "non_compliant", [2]),
    ],
)
def test_settles(run: ModelRun, verdict: str, failed: list[int]) -> None:
    assert settle(run, RUBRIC)
    assert run.verdict == verdict
    assert [f["criterionId"] for f in run.findings if f["verdict"] == "non_compliant"] == failed
    assert all(f["verdict"] != "uncertain" for f in run.findings)


def test_not_evaluated_calls_stay_doubtful() -> None:
    cut = doubtful({6: "Transcripción cortada a los 01:14"})
    unreadable = ModelRun(verdict="uncertain", findings=[], raw_response={"text": "…"}, error="JSON inválido")
    assert not settle(cut, RUBRIC) and not settle(unreadable, RUBRIC)


def test_only_pending_calls_from_the_pipeline(imported: sessionmaker[Session]) -> None:
    with imported() as session:
        runs = {c.call_id: next(r for r in c.runs if r.is_current) for c in session.scalars(select(Case))}
        for run in runs.values():
            example = doubtful({13: "Dijo 389"})
            run.verdict, run.findings, run.raw_response = "uncertain", example.findings, example.raw_response
            run.error, run.run_label = None, "v9.9 automático"
        runs["1002"].run_label = "v9.9"
        runs["1003"].case.status = "in_review"
        session.flush()
        assert settle_pending(session, RUBRIC) == {"compliant": 1}
        assert [call_id for call_id, run in runs.items() if run.verdict == "compliant"] == ["1001"]
