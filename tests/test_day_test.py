"""Prueba de una versión sobre un día de llamadas y su aplicación al activar
(docs/ux/admin-prompt-metrics/26-prueba-sobre-un-dia-especificacion.md §7.6). Datos sintéticos y doble de la IA."""

import json
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from call_audit import day_test, prompt_evaluation
from call_audit.api.app import create_app
from call_audit.config import get_settings
from call_audit.ingestion.import_bench import import_run
from call_audit.persistence.db import get_session
from call_audit.persistence.models import Case, Company, ModelRun, PromptEvaluation, Review, User
from call_audit.rubric import Rubric
from tests.conftest import CATALOG, login

DAY = "2026-10-01"


@pytest.fixture
def pipeline(
    db: sessionmaker[Session], bench_dir: tuple[Path, dict], rubric: Rubric, company: Company
) -> sessionmaker[Session]:
    """Las tres llamadas sintéticas como si las hubiera evaluado el pipeline diario con v9.9."""
    out, rows = bench_dir
    with db() as session, session.begin():
        import_run(
            session, out, rows, CATALOG, rubric, "v9.9 automático", current_model="modelo-a", company_id=company.id
        )
    return db


@pytest.fixture
def admin(pipeline: sessionmaker[Session]) -> User:
    from argon2 import PasswordHasher

    from tests.conftest import PASSWORD

    user = User(
        email="admin@ejemplo.cl",
        name="Admin",
        role="qubico_admin",
        permissions=[],
        password_hash=PasswordHasher().hash(PASSWORD),
    )
    with pipeline() as session, session.begin():
        session.add(user)
    return user


@pytest.fixture
def api(pipeline: sessionmaker[Session], admin: User) -> Iterator[TestClient]:
    app = create_app()

    def session_override() -> Iterator[Session]:
        with pipeline() as session:
            yield session

    app.dependency_overrides[get_session] = session_override
    with TestClient(app) as test_client:
        login(test_client, admin)
        yield test_client


def fake_model(model: str, system: str, user: str) -> tuple[str, float, int]:
    audit = {
        "informacion_seguro": {"estado": "OK"},
        "criterios": [{"id": 12, "estado": "incumple", "evidencia": [{"cita": "Quiero renunciar al seguro."}]}],
    }
    return json.dumps(audit), 0.003, 700


def draft(api: TestClient) -> str:
    active = next(v for v in api.get("/api/admin/prompts").json() if v["status"] == "active")
    major, minor = active["version"].split(".")
    version = f"{major}.{int(minor) + 1}"
    created = api.post(
        "/api/admin/prompts",
        json={
            "source": "text",
            "content": "Eres un evaluador sintético.",
            "version": version,
            "model": get_settings().pipeline_model,
            "changelog": "Prueba sobre un día",
        },
    )
    assert created.status_code == 200, created.text
    return version


def current_run(db: sessionmaker[Session], call_id: str) -> ModelRun:
    with db() as session:
        case = session.scalar(select(Case).where(Case.call_id == call_id))
        return next(r for r in case.runs if r.is_current)


def review(db: sessionmaker[Session], call_id: str, user: User) -> None:
    with db() as session, session.begin():
        case = session.scalar(select(Case).where(Case.call_id == call_id))
        case.status = "reviewed"
        session.add(Review(case_id=case.id, evaluator_id=user.id, final_verdict="compliant", items=[]))


def test_day_test_then_activate_applies_only_eligible_calls(
    api: TestClient, pipeline: sessionmaker[Session], admin: User
) -> None:
    version = draft(api)
    days = api.get(f"/api/admin/prompts/{version}/days").json()
    assert [d["day"] for d in days] == [DAY] and days[0]["calls"] == 3 and days[0]["label"] == "1 de octubre"
    estimate = api.get(f"/api/admin/prompts/{version}/estimate", params={"day": DAY}).json()
    assert estimate["calls"] == 3 and estimate["model"] == get_settings().pipeline_model

    started = api.post(f"/api/admin/prompts/{version}/evaluation", json={"confirm": True, "day": DAY})
    assert started.status_code == 200 and started.json()["total"] == 3
    detail = api.get(f"/api/admin/prompts/{version}").json()
    assert detail["meta"]["status"] == "testing" and detail["testRunning"] is True
    # Una prueba a la vez, de cualquier tipo.
    assert api.post(f"/api/admin/prompts/{version}/evaluation", json={"confirm": True}).status_code == 409

    prompt_evaluation.process_pending(pipeline, caller=fake_model)
    detail = api.get(f"/api/admin/prompts/{version}").json()
    day = detail["dayEvaluation"]
    assert detail["meta"]["status"] == "tested" and day["status"] == "done" and day["dayLabel"] == "1 de octubre"
    assert day["metrics"]["calls"] == 3 and day["metrics"]["errors"] == 0
    assert all(r["next"] for r in day["metrics"]["byCriterion"] if r["criterionId"] == 12)
    calls = api.get(f"/api/admin/prompts/{version}/day-test/calls").json()
    assert calls["total"] == len(calls["rows"]) and all(12 in r["startsFailing"] for r in calls["rows"])

    # Después de la prueba, una persona evalúa una llamada: esa no se toca.
    review(pipeline, "1001", admin)
    preview = api.get(f"/api/admin/prompts/{version}/activation-preview").json()
    assert preview["referenceTested"] is False
    dt = preview["dayTest"]
    assert dt["eligible"] == 2 and dt["skipped"]["reviewed"] == 1 and dt["modelMatches"] is True

    before = current_run(pipeline, "1003")
    reviewed_before = current_run(pipeline, "1001")
    assert (
        api.post(f"/api/admin/prompts/{version}/activate", json={"reason": "Día", "applyDay": True}).status_code == 204
    )

    after = current_run(pipeline, "1003")
    assert after.id != before.id and after.prompt_version == version and after.run_label == f"v{version} automático"
    assert after.verdict == "non_compliant" and 12 in day_test.fails_of(after.findings)
    assert after.cost_usd == pytest.approx(0.003)  # el costo de la prueba, sin volver a pagar
    with pipeline() as session:
        assert session.get(ModelRun, before.id).is_current is False  # la anterior queda, sin ser la vigente
    assert current_run(pipeline, "1001").id == reviewed_before.id
    history = [h["action"] for h in api.get(f"/api/admin/prompts/{version}").json()["history"]]
    assert any("Evaluó con" in h and "No cambió 1" in h for h in history)


def test_calls_that_changed_since_the_test_are_not_applied(api: TestClient, pipeline: sessionmaker[Session]) -> None:
    version = draft(api)
    api.post(f"/api/admin/prompts/{version}/evaluation", json={"confirm": True, "day": DAY})
    prompt_evaluation.process_pending(pipeline, caller=fake_model)
    # El pipeline volvió a evaluar 1002 después de la prueba: su evaluación vigente ya no es la comparada.
    with pipeline() as session, session.begin():
        case = session.scalar(select(Case).where(Case.call_id == "1002"))
        old = next(r for r in case.runs if r.is_current)
        old.is_current = False
        case.runs.append(
            ModelRun(
                model="modelo-a",
                run_label="v9.9 corrida nueva automático",
                is_current=True,
                prompt_version="9.9",
                rubric_version=old.rubric_version,
                verdict="compliant",
                user_prompt=old.user_prompt,
            )
        )
    preview = api.get(f"/api/admin/prompts/{version}/activation-preview").json()["dayTest"]
    assert preview["skipped"]["changedSince"] == 1 and preview["eligible"] == 2
    api.post(f"/api/admin/prompts/{version}/activate", json={"reason": "Día", "applyDay": True})
    assert current_run(pipeline, "1002").run_label == "v9.9 corrida nueva automático"


def test_activate_without_apply_keeps_the_day(api: TestClient, pipeline: sessionmaker[Session]) -> None:
    version = draft(api)
    api.post(f"/api/admin/prompts/{version}/evaluation", json={"confirm": True, "day": DAY})
    prompt_evaluation.process_pending(pipeline, caller=fake_model)
    before = current_run(pipeline, "1003").id
    assert api.post(f"/api/admin/prompts/{version}/activate", json={"reason": "Sin aplicar"}).status_code == 204
    assert current_run(pipeline, "1003").id == before


def test_active_version_cannot_be_tested_on_a_day(api: TestClient) -> None:
    active = next(v for v in api.get("/api/admin/prompts").json() if v["status"] == "active")
    started = api.post(f"/api/admin/prompts/{active['version']}/evaluation", json={"confirm": True, "day": DAY})
    assert started.status_code == 409 and started.json()["detail"] == "invalid_state"


def test_day_without_calls_is_refused(api: TestClient) -> None:
    version = draft(api)
    started = api.post(f"/api/admin/prompts/{version}/evaluation", json={"confirm": True, "day": "2030-01-01"})
    assert started.status_code == 409 and started.json()["detail"] == "no_day_calls"


def test_stopped_day_test_leaves_draft_failed(api: TestClient, pipeline: sessionmaker[Session]) -> None:
    version = draft(api)
    api.post(f"/api/admin/prompts/{version}/evaluation", json={"confirm": True, "day": DAY})
    assert api.post(f"/api/admin/prompts/{version}/evaluation/stop").status_code == 204
    prompt_evaluation.process_pending(pipeline, caller=fake_model)
    detail = api.get(f"/api/admin/prompts/{version}").json()
    assert detail["meta"]["status"] == "test_failed" and detail["dayEvaluation"]["status"] == "stopped"
    assert api.get(f"/api/admin/prompts/{version}/activation-preview").json()["dayTest"] is None


def test_calls_missing_from_the_test_are_evaluated_after_activating(
    api: TestClient, pipeline: sessionmaker[Session], admin: User
) -> None:
    version = draft(api)
    api.post(f"/api/admin/prompts/{version}/evaluation", json={"confirm": True, "day": DAY})
    prompt_evaluation.process_pending(pipeline, caller=fake_model)

    # Llega otra llamada del mismo día después de la prueba, y una más que una persona ya está evaluando.
    with pipeline() as session, session.begin():
        source = session.scalar(select(Case).where(Case.call_id == "1003"))
        base = next(r for r in source.runs if r.is_current)
        for call_id in ("2001", "2002"):
            case = Case(
                call_id=call_id,
                recording=f"rec_{call_id}",
                call_date=DAY,
                agent_id=source.agent_id,
                duration_ms=1000,
                transcript=source.transcript,
                call_metadata=source.call_metadata,
                locked_by_id=admin.id if call_id == "2002" else None,
            )
            case.runs.append(
                ModelRun(
                    model="modelo-a",
                    run_label="v9.9 automático",
                    is_current=True,
                    prompt_version="9.9",
                    rubric_version=base.rubric_version,
                    verdict="compliant",
                    findings=[],
                    input_data=base.input_data,
                    user_prompt=base.user_prompt,
                )
            )
            session.add(case)

    missing = api.get(f"/api/admin/prompts/{version}/activation-preview").json()["dayTest"]["missing"]
    assert [(g["day"], g["calls"], g["sameDay"]) for g in missing] == [(DAY, 1, True)]

    activated = api.post(
        f"/api/admin/prompts/{version}/activate", json={"reason": "Día", "applyDay": True, "applyMissing": [DAY]}
    )
    assert activated.status_code == 204
    apply = api.get(f"/api/admin/prompts/{version}").json()["applyEvaluation"]
    assert apply["status"] == "queued" and apply["total"] == 1

    prompt_evaluation.process_pending(pipeline, caller=fake_model)
    assert current_run(pipeline, "2001").prompt_version == version
    assert current_run(pipeline, "2002").prompt_version == "9.9"
    with pipeline() as session:
        done = session.scalar(select(PromptEvaluation).where(PromptEvaluation.purpose == "apply"))
        assert done.status == "done" and done.metrics["applied"] == 1


def test_apply_batch_respects_people_who_started_meanwhile(
    api: TestClient, pipeline: sessionmaker[Session], admin: User
) -> None:
    """Si una persona empieza a evaluar mientras corre la evaluación de lo que faltaba, esa llamada no cambia."""
    version = draft(api)
    api.post(f"/api/admin/prompts/{version}/evaluation", json={"confirm": True, "day": DAY})
    prompt_evaluation.process_pending(pipeline, caller=fake_model)
    with pipeline() as session, session.begin():
        evaluation = session.scalar(select(PromptEvaluation).where(PromptEvaluation.purpose == "day"))
        target = evaluation.results[0]["caseId"]
        case = session.get(Case, target)
        case.locked_by_id = admin.id
        reasons = day_test.promote(session, evaluation, [target])
    assert reasons == {target: "reviewed"}
