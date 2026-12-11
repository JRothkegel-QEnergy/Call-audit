"""Llamadas diarias del Supervisor 2: mismos números que el reporte y evaluación aparte de la del evaluador."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from call_audit import companies, daily_calls
from call_audit.persistence.models import Case, Company, ModelRun, Review, SupervisorReview, User
from tests.conftest import PASSWORD, login
from tests.test_admin import admin  # noqa: F401
from tests.test_daily_report import DAY, verify


@pytest.fixture(autouse=True)
def from_the_test_day(monkeypatch: pytest.MonkeyPatch) -> None:
    """Las llamadas de prueba son de antes del corte de diciembre."""
    monkeypatch.setattr(daily_calls, "FIRST_DAY", DAY)


@pytest.fixture
def boss(db: sessionmaker[Session], users: dict[str, User], company: Company) -> User:
    user = User(
        email="sup2@ejemplo.cl",
        name="Jefa",
        role="qubico_verifier",
        permissions=["view_model_io"],
        password_hash=users["evaluator"].password_hash,
        company_id=company.id,
    )
    assert PASSWORD
    with db() as session, session.begin():
        session.add(user)
    return user


def case_id(db: sessionmaker[Session], call_id: str) -> str:
    with db() as session:
        return session.scalar(select(Case.id).where(Case.call_id == call_id))


def rows(client: TestClient, **params: object) -> dict[str, dict]:
    response = client.get(f"/api/daily-calls/{DAY}", params=params)
    assert response.status_code == 200, response.text
    return {r["callId"]: r for r in response.json()["rows"]}


def save(client: TestClient, case: str, changes: dict[int, str] | None = None, seen: str | None = "current"):
    current = client.get(f"/api/cases/{case}").json()["current"]
    verdicts = {cid: current["criteria"].get(str(cid), "compliant") for cid in range(1, 34)}
    items = [
        {
            "criterionId": cid,
            "action": "corrected" if cid in (changes or {}) else "accepted_unchanged",
            "verdict": (changes or {}).get(cid, verdict),
        }
        for cid, verdict in verdicts.items()
    ]
    seen = current["decidedAt"] if seen == "current" else seen
    return client.post(f"/api/cases/{case}/supervisor-review", json={"items": items, "seenDecisionAt": seen})


def test_days_use_qubyt_until_someone_evaluates(client: TestClient, imported, boss: User) -> None:
    login(client, boss)
    day = client.get("/api/daily-calls").json()
    assert day["total"] == 1
    assert day["rows"] == [
        {"date": DAY, "calls": 3, "rejected": 2, "approved": 1, "noResult": 0, "evaluated": 0, "notEvaluated": 3}
    ]
    row = rows(client)["1002"]
    assert (row["verdict"], row["rejected"], row["evaluatedBy"], row["modified"]) == (
        "non_compliant",
        [30],
        "Qubyt",
        False,
    )
    assert len(row["approved"]) == 32


def test_filters_sort_and_pages(client: TestClient, imported, boss: User) -> None:
    with imported() as session, session.begin():
        case = session.scalar(select(Case).where(Case.call_id == "1003"))
        case.call_metadata = {"typification": [{"outcome": "RENUNCIA", "reason": "Retracto"}]}
    login(client, boss)
    assert set(rows(client, verdict="non_compliant")) == {"1002", "1003"}
    assert set(rows(client, criterion=12)) == {"1003"}
    assert set(rows(client, call="1001")) == {"1001"}
    assert set(rows(client, type="RENUNCIA")) == {"1003"}
    assert set(rows(client, type="")) == {"1001", "1002"}
    assert set(rows(client, evaluation="not_evaluated")) == {"1001", "1002", "1003"}
    assert list(rows(client, dir="desc")) == ["1003", "1002", "1001"]
    assert rows(client, page=2) == {}


def test_supervisor_keeps_the_evaluator_decision(
    client: TestClient, imported, users: dict[str, User], boss: User
) -> None:
    case = case_id(imported, "1002")
    login(client, users["evaluator"])
    fixed = {"criterionId": 30, "action": "corrected", "verdict": "compliant"}
    assert client.post(f"/api/cases/{case}/review", json={"items": [fixed]}).status_code == 204
    login(client, boss)
    row = rows(client)["1002"]
    assert (row["verdict"], row["evaluatedBy"], row["modified"]) == ("compliant", "Evaluadora", False)

    detail = client.get(f"/api/cases/{case}").json()
    assert detail["modelRuns"] == [] and detail["current"]["criteria"]["30"] == "compliant"
    assert [h["role"] for h in detail["current"]["history"]["30"]] == ["evaluator"]
    assert client.post(f"/api/cases/{case}/review", json={"items": [fixed]}).status_code == 403
    assert save(client, case, {8: "non_compliant"}).status_code == 204

    row = rows(client)["1002"]
    assert (row["rejected"], row["evaluatedBy"], row["modified"]) == ([8], "Jefa", True)
    assert set(rows(client, evaluation="modified")) == {"1002"}
    with imported() as session:
        assert session.scalar(select(Review)).items[0]["verdict"] == "compliant"
        assert session.get(Case, case).status == "overridden"


def test_saving_without_changes_is_evaluated_but_not_modified(client: TestClient, imported, boss: User) -> None:
    case = case_id(imported, "1002")
    login(client, boss)
    assert save(client, case).status_code == 204
    row = rows(client)["1002"]
    assert (row["evaluated"], row["modified"], row["rejected"]) == (True, False, [30])
    with imported() as session, session.begin():
        assert session.get(Case, case).status == "closed"
    # Vuelve a entrar y cambia su propia decisión.
    assert save(client, case, {30: "compliant"}).status_code == 204
    assert rows(client)["1002"]["modified"]
    with imported() as session:
        assert len(session.scalars(select(SupervisorReview)).all()) == 1


def test_newer_decisions_are_not_overwritten(client: TestClient, imported, users: dict[str, User], boss: User) -> None:
    case = case_id(imported, "1002")
    verify(imported, users["evaluator"], "1002", 30, "compliant")
    login(client, boss)
    stale = save(client, case, seen=None)
    assert stale.status_code == 409 and stale.json()["detail"]["errors"] == ["Evaluadora"]
    assert save(client, case).status_code == 204
    login(client, users["evaluator"])
    item = {"criterionId": 30, "action": "confirmed", "verdict": "non_compliant"}
    late = client.post(f"/api/cases/{case}/review", json={"items": [item]})
    assert late.status_code == 409 and late.json()["detail"] == "supervisor_evaluated"


def test_calibration_by_the_supervisor_counts_as_modified(client: TestClient, imported, boss: User) -> None:
    verify(imported, boss, "1002", 30, "compliant")
    login(client, boss)
    row = rows(client)["1002"]
    assert (row["modified"], row["evaluated"], row["evaluatedBy"]) == (True, False, "Qubyt")


def test_call_without_result(client: TestClient, imported, boss: User) -> None:
    with imported() as session, session.begin():
        run = session.scalar(select(ModelRun).join(Case).where(Case.call_id == "1001"))
        run.error, run.findings, run.verdict = "timeout", [], "uncertain"
    login(client, boss)
    assert client.get("/api/daily-calls").json()["rows"][0]["noResult"] == 1
    assert set(rows(client, verdict="none")) == {"1001"}
    assert save(client, case_id(imported, "1001"), {8: "non_compliant"}).status_code == 204
    row = rows(client)["1001"]
    assert (row["verdict"], row["modified"], row["evaluatedBy"]) == ("non_compliant", False, "Jefa")


def test_the_report_uses_the_supervisor_decision(
    client: TestClient,
    imported,
    admin: User,  # noqa: F811
    boss: User,
    company: Company,
) -> None:
    url = f"/api/admin/companies/{company.id}/daily-reports"
    login(client, admin)
    assert client.post(f"{url}/{DAY}").status_code == 201
    login(client, boss)
    assert save(client, case_id(imported, "1002"), {30: "compliant"}).status_code == 204
    login(client, admin)
    assert client.get(url).json()[0]["hasChanges"]
    assert client.get(f"{url}/{DAY}").json()["approved"] == 2


def test_only_their_company_and_role(client: TestClient, imported, users: dict[str, User], boss: User) -> None:
    case = case_id(imported, "1002")
    login(client, users["evaluator"])
    assert client.get("/api/daily-calls").status_code == 403
    assert client.post(f"/api/cases/{case}/supervisor-review", json={"items": []}).status_code == 403
    login(client, boss)
    assert client.post(f"/api/cases/{case}/supervisor-review", json={"items": []}).status_code == 422
    with imported() as session, session.begin():
        session.get(Case, case).company_id = companies.create(session, "Otra").id
    assert set(rows(client)) == {"1001", "1003"}
    assert client.post(f"/api/cases/{case}/supervisor-review", json={"items": []}).status_code == 404


def test_calls_before_the_first_day_are_hidden(
    client: TestClient, imported, boss: User, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Las llamadas anteriores a diciembre fueron de calibración: el Supervisor 2 no las ve."""
    monkeypatch.setattr(daily_calls, "FIRST_DAY", "2026-12-01")
    login(client, boss)
    assert client.get("/api/daily-calls").json()["total"] == 0
    assert rows(client) == {}
