"""Reporte diario: Excel por empresa y día, versiones al recalibrar y acceso solo del admin Qubico."""

import io
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from openpyxl import load_workbook
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from call_audit import companies
from call_audit.api import routes_reports
from call_audit.config import get_settings
from call_audit.daily_report import CallResult, observations, to_xlsx
from call_audit.ingestion import sftp_store
from call_audit.persistence.models import Case, Company, DailyReport, DisagreementVerification, ModelRun, User
from tests.conftest import login
from tests.test_admin import admin  # noqa: F401

DAY = "2026-10-01"


@pytest.fixture
def url(company: Company) -> str:
    return f"/api/admin/companies/{company.id}/daily-reports"


def rows_of(client: TestClient, report_id: str) -> dict[str, dict[str, str]]:
    response = client.get(f"/api/admin/daily-reports/{report_id}/file")
    assert response.status_code == 200
    header, *rows = load_workbook(io.BytesIO(response.content)).active.iter_rows(values_only=True)
    assert [h for h in header if h[1:].isdigit()] == [f"C{n:02d}" for n in range(1, 34)]
    return {r[0]: dict(zip(header, (v or "" for v in r), strict=True)) for r in rows}


def verify(db: sessionmaker[Session], user: User, call_id: str, criterion: int, correct: str) -> None:
    with db() as session, session.begin():
        case = session.scalar(select(Case).where(Case.call_id == call_id))
        session.add(
            DisagreementVerification(
                case_id=case.id,
                criterion_id=criterion,
                outcome="ai_error",
                correct=correct,
                reviewer_fail_at=False,
                ai_verdict_at="non_compliant",
                version_at="9.9",
                note="nota interna",
                decided_by_id=user.id,
            )
        )


def test_generates_without_reviews(client: TestClient, admin: User, url: str) -> None:  # noqa: F811
    login(client, admin)
    assert client.get(url).json() == [{"date": DAY, "calls": 3, "latestVersion": None, "hasChanges": False}]
    before = client.get(f"{url}/{DAY}").json()
    assert (before["calls"], before["reviewed"], before["approved"], before["rejected"]) == (3, 0, 1, 2)
    assert before["hasChanges"] and before["versions"] == []

    report = client.post(f"{url}/{DAY}")
    assert report.status_code == 201 and report.json()["version"] == 1
    rows = rows_of(client, report.json()["id"])
    assert rows["1001"]["ESTADO_CALIDAD"] == "APROBADA"
    assert rows["1002"]["ESTADO_CALIDAD"] == "RECHAZADA"
    assert rows["1002"]["C30"] == "NO CUMPLE" and rows["1002"]["C08"] == "CUMPLE"
    assert rows["1002"]["OBSERVACIONES"] == "Motivo 30 (min 00:04)."
    assert rows["1002"]["EVALUADOR"] == "Qubyt"


def test_recalibration_issues_a_new_version_and_keeps_the_old_one(
    client: TestClient,
    imported: sessionmaker[Session],
    admin: User,  # noqa: F811
    url: str,
) -> None:
    login(client, admin)
    first = client.post(f"{url}/{DAY}").json()
    assert not client.get(url).json()[0]["hasChanges"]
    repeated = client.post(f"{url}/{DAY}")
    assert repeated.status_code == 409 and repeated.json()["detail"] == "no_changes"

    verify(imported, admin, "1002", 30, "compliant")
    assert client.get(url).json()[0]["hasChanges"]
    changed = client.get(f"{url}/{DAY}").json()
    assert changed["hasChanges"] and changed["reviewed"] == 0  # un criterio calibrado no es una llamada revisada
    second = client.post(f"{url}/{DAY}").json()
    assert second["version"] == 2
    old, new = rows_of(client, first["id"]), rows_of(client, second["id"])
    assert old["1002"]["ESTADO_CALIDAD"] == "RECHAZADA"
    assert new["1002"]["ESTADO_CALIDAD"] == "APROBADA" and new["1002"]["EVALUADOR"] == "Admin"
    assert new["1002"]["OBSERVACIONES"] == ""
    assert old.keys() == new.keys()
    verify(imported, admin, "1001", 8, "non_compliant")
    third = rows_of(client, client.post(f"{url}/{DAY}").json()["id"])
    assert third["1001"]["C08"] == "NO CUMPLE" and "interna" not in third["1001"]["OBSERVACIONES"]
    assert [v["version"] for v in client.get(f"{url}/{DAY}").json()["versions"]] == [3, 2, 1]
    # Borrar una calibración también es un cambio.
    with imported() as session, session.begin():
        session.delete(session.scalar(select(DisagreementVerification)))
    assert client.get(url).json()[0]["hasChanges"]


def test_uses_the_evaluator_review(
    client: TestClient,
    imported: sessionmaker[Session],
    users: dict[str, User],
    admin: User,  # noqa: F811
    url: str,
) -> None:
    with imported() as session:
        case_id = session.scalar(select(Case.id).where(Case.call_id == "1001"))
    login(client, users["evaluator"])
    item = {"criterionId": 25, "action": "added", "verdict": "non_compliant", "comment": "Faltó un seguro"}
    assert client.post(f"/api/cases/{case_id}/review", json={"items": [item]}).status_code == 204
    client.post("/api/auth/logout")
    login(client, admin)
    row = rows_of(client, client.post(f"{url}/{DAY}").json()["id"])["1001"]
    assert (row["ESTADO_CALIDAD"], row["EVALUADOR"], row["C25"]) == ("RECHAZADA", "Evaluadora", "NO CUMPLE")
    assert row["OBSERVACIONES"] == "Faltó un seguro."


def test_trays_filter_by_call_day(client: TestClient, imported: sessionmaker[Session], users: dict[str, User]) -> None:
    with imported() as session, session.begin():
        case = session.scalar(select(Case).where(Case.call_id == "1001"))
        case.call_date, case_id = "2026-10-02", case.id
    login(client, users["evaluator"])
    queue = client.get("/api/queue", params={"callDate": "2026-10-02"}).json()
    assert [r["callId"] for r in queue["rows"]] == ["1001"] and queue["total"] == 3
    assert client.post("/api/queue/next", json={"callDate": "2026-10-02"}).json() == {"caseId": case_id}
    item = {"criterionId": 30, "action": "confirmed", "verdict": "compliant"}
    assert client.post(f"/api/cases/{case_id}/review", json={"items": [item]}).status_code == 204
    mine = client.get("/api/my-reviews").json()
    assert [(r["callId"], r["callDate"]) for r in mine] == [("1001", "2026-10-02")]


def test_failed_run_is_not_reported_as_compliant(
    client: TestClient,
    imported: sessionmaker[Session],
    admin: User,  # noqa: F811
    url: str,
) -> None:
    with imported() as session, session.begin():
        run = session.scalar(select(ModelRun).join(Case).where(Case.call_id == "1001"))
        run.error, run.findings, run.verdict = "timeout", [], "uncertain"
    login(client, admin)
    assert set(rows_of(client, client.post(f"{url}/{DAY}").json()["id"])) == {"1002", "1003"}
    verify(imported, admin, "1001", 30, "compliant")  # un criterio suelto no basta para evaluar la llamada
    data = client.get(f"{url}/{DAY}").json()
    assert (data["notEvaluated"], data["hasChanges"]) == (1, False)


def test_days_and_companies_do_not_mix(
    client: TestClient,
    imported: sessionmaker[Session],
    admin: User,  # noqa: F811
    url: str,
) -> None:
    with imported() as session, session.begin():
        other = companies.create(session, "Otra").id
        session.scalar(select(Case).where(Case.call_id == "1001")).call_date = "2026-10-02"
        session.scalar(select(Case).where(Case.call_id == "1002")).company_id = other
    login(client, admin)
    assert set(rows_of(client, client.post(f"{url}/{DAY}").json()["id"])) == {"1003"}
    empty = client.post(f"{url}/2026-10-03")
    assert empty.status_code == 409 and empty.json()["detail"] == "no_calls"


def test_only_the_admin(client: TestClient, users: dict[str, User], url: str) -> None:
    login(client, users["supervisor"])
    assert client.get(url).status_code == 403
    assert client.get(f"{url}/{DAY}").status_code == 403
    assert client.post(f"{url}/{DAY}").status_code == 403
    assert client.get("/api/admin/daily-reports/x/file").status_code == 403
    assert client.post("/api/admin/daily-reports/x/upload").status_code == 403


def test_text_is_never_a_formula() -> None:
    cell = load_workbook(io.BytesIO(to_xlsx(DailyReport(call_date=DAY, content="A\r\n=1+1\r\n")))).active["A2"]
    assert (cell.value, cell.data_type) == ("=1+1", "s")


def test_uploads_the_latest_version_once(
    client: TestClient,
    imported: sessionmaker[Session],
    admin: User,  # noqa: F811
    url: str,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    settings = get_settings().model_copy(update={"sftp_host": "", "pipeline_local_dir": tmp_path})
    monkeypatch.setattr(routes_reports, "get_settings", lambda: settings)
    login(client, admin)
    first = client.post(f"{url}/{DAY}").json()
    verify(imported, admin, "1002", 30, "compliant")
    second = client.post(f"{url}/{DAY}").json()
    assert second["canUpload"] and second["uploadedAt"] is None
    assert second["fileName"] == f"report_{DAY}_v2.xlsx"
    old = client.post(f"/api/admin/daily-reports/{first['id']}/upload")
    assert (old.status_code, old.json()["detail"]) == (409, "cannot_upload")

    def fail(*_: object) -> None:
        raise OSError("sin conexión")

    upload = f"/api/admin/daily-reports/{second['id']}/upload"
    with monkeypatch.context() as broken:
        broken.setattr(routes_reports, "upload_report", fail)
        assert client.post(upload).status_code == 502
    assert client.get(f"{url}/{DAY}").json()["versions"][0]["canUpload"]  # se puede reintentar

    done = client.post(upload).json()
    assert done["uploadedBy"] == "Admin" and done["uploadedAt"] and not done["canUpload"]
    assert [p.name for p in (tmp_path / "reports").iterdir()] == [second["fileName"]]
    assert client.post(upload).status_code == 409


def test_other_companies_and_old_reports_are_not_uploaded(
    client: TestClient,
    imported: sessionmaker[Session],
    admin: User,  # noqa: F811
    url: str,
) -> None:
    login(client, admin)
    report = client.post(f"{url}/{DAY}").json()
    with imported() as session, session.begin():
        row = session.get(DailyReport, report["id"])
        row.content = row.content.replace(";C01;C02;", ";C31;C33;")
    data = client.get(f"{url}/{DAY}").json()
    assert data["hasChanges"] and not data["versions"][0]["canUpload"]
    with imported() as session, session.begin():
        row = session.get(DailyReport, report["id"])
        row.content = row.content.replace(";C31;C33;", ";C01;C02;")
        row.company.name = "Otra"
    assert not client.get(f"{url}/{DAY}").json()["versions"][0]["canUpload"]


def test_sftp_upload_goes_to_the_reports_folder(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    (tmp_path / "reports").mkdir()

    class FakeSftp:
        def get_channel(self):
            return self

        def settimeout(self, _: float) -> None: ...

        def putfo(self, data: io.BytesIO, remote: str) -> None:
            (tmp_path / remote).write_bytes(data.read())

        def posix_rename(self, old: str, new: str) -> None:
            (tmp_path / old).replace(tmp_path / new)

    class FakeClient:
        def open_sftp(self) -> FakeSftp:
            return FakeSftp()

        def close(self) -> None: ...

    monkeypatch.setattr(sftp_store, "connect", lambda *_: FakeClient())
    # SFTP_DIR es la carpeta de los audios: los reportes no van ahí.
    settings = get_settings().model_copy(update={"sftp_host": "sftp.test", "sftp_dir": "audios"})
    sftp_store.upload_report(settings, "report_x.xlsx", b"excel")
    assert [(p.name, p.read_bytes()) for p in (tmp_path / "reports").iterdir()] == [("report_x.xlsx", b"excel")]


def set_run(db: sessionmaker[Session], call_id: str, verdict: str, rule: str, finding: dict) -> None:
    with db() as session, session.begin():
        run = session.scalar(select(ModelRun).join(Case).where(Case.call_id == call_id))
        run.verdict, run.applied_rule = verdict, rule
        run.findings = [{"evidence": None, "confidence": 0.9} | finding]


def test_only_two_states(
    client: TestClient,
    imported: sessionmaker[Session],
    admin: User,  # noqa: F811
    url: str,
) -> None:
    quote = {"criterionId": 7, "verdict": "uncertain", "comment": "Derivó mal"}
    set_run(imported, "1001", "non_compliant", "Rechaza: incumple 7", quote)
    unknown = {"criterionId": 6, "verdict": "not_applicable", "comment": "Sin información del seguro"}
    set_run(imported, "1002", "uncertain", "Dudosa: indeterminado 6", unknown)
    cut = {"criterionId": 6, "verdict": "uncertain", "comment": "Transcripción cortada a los 01:14"}
    set_run(imported, "1003", "uncertain", "Dudosa: indeterminado 6", cut)
    login(client, admin)
    rows = rows_of(client, client.post(f"{url}/{DAY}").json()["id"])
    assert (rows["1001"]["ESTADO_CALIDAD"], rows["1001"]["C07"]) == ("RECHAZADA", "NO CUMPLE")
    assert rows["1001"]["OBSERVACIONES"] == "Derivó mal."
    assert (rows["1002"]["ESTADO_CALIDAD"], rows["1002"]["C06"]) == ("APROBADA", "CUMPLE")
    assert "1003" not in rows  # no se puede decir que cumple: queda fuera hasta que se evalúe
    states = {v for r in rows.values() for k, v in r.items() if k[1:].isdigit()}
    assert states == {"CUMPLE", "NO CUMPLE"}


def test_rejections_by_criterion(
    client: TestClient,
    imported: sessionmaker[Session],
    admin: User,  # noqa: F811
    url: str,
) -> None:
    set_run(imported, "1001", "compliant", "", {"criterionId": 8, "verdict": "compliant", "comment": ""})
    set_run(imported, "1002", "non_compliant", "Rechaza: incumple 7 y 30", {"criterionId": 7, "verdict": "uncertain"})
    set_run(imported, "1003", "non_compliant", "Rechaza: incumple 30", {"criterionId": 30, "verdict": "non_compliant"})
    login(client, admin)
    data = client.get(f"{url}/{DAY}").json()
    rows = {r["criterionId"]: r for r in data["criteria"]}
    assert len(rows) == 33 and rows[30]["description"]
    assert (rows[30]["rejected"], rows[30]["only"]) == (2, 1)  # en 1002 también incumple el 7
    assert (rows[7]["rejected"], rows[7]["only"]) == (1, 0)
    assert sum(r["rejected"] for r in data["criteria"]) == 3

    # Una llamada sin evaluar no cuenta.
    cut = {"criterionId": 6, "verdict": "uncertain", "comment": "Transcripción cortada a los 01:14"}
    set_run(imported, "1003", "uncertain", "Dudosa: indeterminado 6", cut)
    rows = {r["criterionId"]: r for r in client.get(f"{url}/{DAY}").json()["criteria"]}
    assert (rows[30]["rejected"], rows[30]["only"]) == (1, 0)


def test_observations_read_like_a_person_wrote_them() -> None:
    result = CallResult(
        call_id="1",
        recording="",
        verdict="non_compliant",
        evaluator="",
        evaluated_at=None,
        reviewed=False,
        criteria={7: "non_compliant", 9: "compliant", 25: "non_compliant", 30: "non_compliant", 31: "non_compliant"},
        comments={7: "derivó mal.", 9: "no va", 25: "Derivó mal", 30: "Cortó a los 01:10", 31: ""},
        minutes={7: "02:15", 30: "01:10"},
    )
    assert observations(result, [7, 9, 25, 30, 31]) == "Derivó mal (min 02:15). Derivó mal. Cortó a los 01:10."
