import pytest
from argon2 import PasswordHasher
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from call_audit.persistence.models import Case, User
from call_audit.rubric import Rubric
from tests.conftest import PASSWORD, login


@pytest.fixture
def admin(imported: sessionmaker[Session]) -> User:
    user = User(
        email="admin@qubico-ejemplo.cl",
        name="Admin",
        role="qubico_admin",
        permissions=[],
        password_hash=PasswordHasher().hash(PASSWORD),
    )
    with imported() as session, session.begin():
        session.add(user)
    return user


def case_id(client: TestClient, call_id: str) -> str:
    rows = client.get("/api/queue").json()["rows"]
    return next(r["id"] for r in rows if r["callId"] == call_id)


def test_requires_session(client: TestClient) -> None:
    assert client.get("/api/auth/me").json() is None
    assert client.get("/api/queue").status_code == 401


def test_rejects_wrong_password(client: TestClient, users: dict[str, User]) -> None:
    response = client.post("/api/auth/login", json={"email": users["evaluator"].email, "password": "otra"})
    assert response.status_code == 401


def test_queue_puts_rejections_first(client: TestClient, users: dict[str, User]) -> None:
    login(client, users["evaluator"])
    rows = client.get("/api/queue").json()["rows"]
    assert [r["engineVerdict"] for r in rows] == ["non_compliant", "non_compliant", "compliant"]
    filtered = client.get("/api/queue", params={"engineVerdict": "compliant"}).json()
    assert len(filtered["rows"]) == 1
    assert filtered["total"] == 3
    by_call = client.get("/api/queue", params={"callId": rows[0]["callId"]}).json()
    assert [r["callId"] for r in by_call["rows"]] == [rows[0]["callId"]]


def test_queue_filters_by_criterion(client: TestClient, users: dict[str, User]) -> None:
    login(client, users["evaluator"])
    # 1001 tiene el criterio 30 en Cumple: solo calza la que lo incumple.
    queue = client.get("/api/queue", params={"criterionId": 30}).json()
    assert [r["callId"] for r in queue["rows"]] == ["1002"] and queue["total"] == 3
    next_id = client.post("/api/queue/next", json={"criterionId": 30}).json()["caseId"]
    assert next_id == queue["rows"][0]["id"]
    # Sin resultados, el total sigue siendo el de toda la cola (no es «Fin de jornada»).
    empty = client.get("/api/queue", params={"criterionId": 8}).json()
    assert empty["rows"] == [] and empty["total"] == 3


def test_queue_block_ignores_not_applicable(
    client: TestClient, imported: sessionmaker[Session], users: dict[str, User], rubric: Rubric
) -> None:
    block = next(b.id for b in rubric.blocks if 30 in b.criteria)
    with imported() as session, session.begin():
        run = session.scalar(select(Case).where(Case.call_id == "1001")).runs[0]
        run.findings = [{**f, "verdict": "not_applicable"} for f in run.findings]
        assert 30 in {f["criterionId"] for f in run.findings}
    login(client, users["evaluator"])
    calls = [r["callId"] for r in client.get("/api/queue", params={"blockId": block}).json()["rows"]]
    assert "1002" in calls and "1001" not in calls


def test_agent_name_is_shown_as_first_and_last_name() -> None:
    from call_audit.api.serializers import agent_name

    assert agent_name("KARINA.RECABARREN") == "Karina Recabarren"
    assert agent_name("ROBERTO.ZUÑIGA") == "Roberto Zuñiga"


def test_evaluator_never_sees_client_verdict_or_model_io(client: TestClient, users: dict[str, User]) -> None:
    login(client, users["evaluator"])
    case = client.get(f"/api/cases/{case_id(client, '1002')}").json()
    assert case["externalQualityVerdict"] is None
    assert case["externalComment"] is None
    assert case["modelRuns"] == []
    assert {f["criterionId"] for f in case["findings"]} >= {1, 30}
    assert client.get("/api/discrepancies").status_code == 403


def test_model_io_permission_shows_prompt_and_raw_response(client: TestClient, users: dict[str, User]) -> None:
    login(client, users["evaluator_io"])
    case = client.get(f"/api/cases/{case_id(client, '1002')}").json()
    run = case["modelRuns"][0]
    assert run["promptSections"][0]["text"] == "Eres un evaluador (sintético)."
    assert run["rawResponse"]["resumen"] == "Sintético"
    assert case["externalQualityVerdict"] is None


def test_supervisor_sees_client_verdict(client: TestClient, users: dict[str, User]) -> None:
    login(client, users["supervisor"])
    case = client.get(f"/api/cases/{case_id(client, '1002')}").json()
    assert case["externalQualityVerdict"] == "compliant"
    assert "[TELEFONO]" in case["externalComment"]


def test_review_flow_until_approval(client: TestClient, users: dict[str, User]) -> None:
    login(client, users["evaluator"])
    next_id = client.post("/api/queue/next", json={}).json()["caseId"]
    assert client.get(f"/api/cases/{next_id}").json()["status"] == "in_review"
    items = [{"criterionId": 30, "action": "corrected", "verdict": "compliant", "correctionReason": "Otro"}]
    response = client.post(f"/api/cases/{next_id}/review", json={"items": items, "reviewSeconds": 300})
    assert response.status_code == 204
    assert client.post(f"/api/cases/{next_id}/review", json={"items": items}).status_code == 409
    mine = client.get("/api/my-reviews").json()
    assert mine[0]["myVerdict"] == "compliant" and mine[0]["status"] == "awaiting_approval"
    assert client.get("/api/stats/day").json()["corrected"] == 1

    login(client, users["supervisor"])
    pending = client.get("/api/approvals").json()
    assert [p["caseId"] for p in pending] == [next_id]
    assert "corrected_ai" in pending[0]["flags"]
    assert client.post("/api/approvals", json={"caseIds": [next_id]}).status_code == 204
    assert client.get(f"/api/cases/{next_id}").json()["status"] == "closed"


def test_notes_by_finding_only_editable_by_author(client: TestClient, users: dict[str, User]) -> None:
    login(client, users["evaluator"])
    cid = case_id(client, "1002")
    note = client.post(
        f"/api/cases/{cid}/notes", json={"scope": "finding", "criterionId": 30, "text": " Revisar "}
    ).json()
    assert note["text"] == "Revisar" and note["authorRole"] == "evaluator"
    assert client.post(f"/api/cases/{cid}/notes", json={"scope": "finding", "text": "x"}).status_code == 422
    login(client, users["supervisor"])
    assert client.patch(f"/api/notes/{note['id']}", json={"text": "otra"}).status_code == 403


def test_discrepancy_tree(client: TestClient, users: dict[str, User], admin: User) -> None:
    # D-48: Discrepancias, por ahora, solo para el admin de Qubico.
    login(client, users["supervisor"])
    assert client.get("/api/discrepancies").status_code == 403
    login(client, admin)
    rows = {r["callId"]: r for r in client.get("/api/discrepancies").json()}
    assert rows["1001"]["branch"] == "match"
    assert rows["1002"]["branch"] == "ai_only_fail"
    assert rows["1002"]["aiFailCriteria"] == [30]
    assert rows["1003"]["branch"] == "match"

    cid = rows["1002"]["caseId"]
    body = {"classification": "ai_correct", "criterionIds": [30], "note": "Bien rechazada"}
    assert client.post(f"/api/discrepancies/{cid}", json=body).status_code == 204
    assert client.post(f"/api/discrepancies/{cid}/presentation", json={"presented": True}).status_code == 204
    row = next(r for r in client.get("/api/discrepancies").json() if r["caseId"] == cid)
    assert row["classification"] == "ai_correct"
    assert row["presentation"] == "presented"


def test_presentation_only_for_ai_correct(client: TestClient, admin: User) -> None:
    login(client, admin)
    cid = next(r["caseId"] for r in client.get("/api/discrepancies").json() if r["callId"] == "1002")
    assert client.post(f"/api/discrepancies/{cid}/presentation", json={"presented": True}).status_code == 409


def test_opening_a_case_locks_it_for_the_evaluator(client: TestClient, users: dict[str, User]) -> None:
    login(client, users["evaluator"])
    cid = case_id(client, "1001")
    case = client.get(f"/api/cases/{cid}").json()
    assert case["status"] == "in_review"
    assert case["lockedBy"]["name"] == "Evaluadora"


def test_escalated_case_shows_in_my_reviews(client: TestClient, users: dict[str, User]) -> None:
    login(client, users["evaluator"])
    cid = case_id(client, "1003")
    assert client.post(f"/api/cases/{cid}/escalate", json={"reason": "Duda de criterio"}).status_code == 204
    row = client.get("/api/my-reviews").json()[0]
    assert row["status"] == "escalated" and row["myVerdict"] is None


def test_stats_not_in_v0_are_empty_and_actions_501(client: TestClient, users: dict[str, User]) -> None:
    login(client, users["supervisor"])
    assert client.get("/api/agents/stats").json() == []
    assert client.get("/api/criteria/heatmap").json() == {"agents": [], "rows": []}
    assert client.post("/api/export").status_code == 501


def test_criteria_stats_count_only_confirmed_findings(client: TestClient, users: dict[str, User]) -> None:
    login(client, users["supervisor"])
    assert client.get("/api/criteria/stats").json() == []
    login(client, users["evaluator"])
    cid = case_id(client, "1003")
    items = [{"criterionId": 12, "action": "confirmed", "verdict": "non_compliant"}]
    assert client.post(f"/api/cases/{cid}/review", json={"items": items}).status_code == 204
    login(client, users["supervisor"])
    assert client.get("/api/criteria/stats").json() == [{"criterionId": 12, "count": 1, "pct": 100.0, "deltaPts": 0}]


def test_case_opens_without_audio_when_signing_fails(
    client: TestClient, users: dict[str, User], monkeypatch: pytest.MonkeyPatch
) -> None:
    from botocore.exceptions import NoCredentialsError

    from call_audit.config import get_settings

    monkeypatch.setattr(get_settings(), "s3_bucket", "bucket-de-prueba")

    def fail(*args: object, **kwargs: object) -> None:
        raise NoCredentialsError()

    monkeypatch.setattr("boto3.client", fail)
    login(client, users["supervisor"])
    response = client.get(f"/api/cases/{case_id(client, '1001')}")
    assert response.status_code == 200
    assert response.json()["audioUrl"] is None
