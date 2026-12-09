"""Activar una versión del prompt sin probar (docs/ux/admin-prompt-metrics/27-activar-sin-prueba.md).
Datos sintéticos y doble de la IA: no gasta."""

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from call_audit import prompt_evaluation
from call_audit.persistence.models import AccessLog
from tests.test_day_test import DAY, admin, api, current_run, draft, fake_model, pipeline  # noqa: F401

REASON = "Cambio acotado pedido por S4P"


def activate(api: TestClient, version: str, **body) -> int:  # noqa: F811
    return api.post(f"/api/admin/prompts/{version}/activate", json={"reason": REASON, **body}).status_code


def meta(api: TestClient, version: str) -> dict:  # noqa: F811
    return api.get(f"/api/admin/prompts/{version}").json()["meta"]


def test_draft_is_activated_without_test(api: TestClient, pipeline: sessionmaker[Session]) -> None:  # noqa: F811
    previous = next(v for v in api.get("/api/admin/prompts").json() if v["status"] == "active")["version"]
    version = draft(api)
    before = current_run(pipeline, "1003").id
    assert activate(api, version) == 422  # el camino normal sigue exigiendo prueba
    assert activate(api, version, withoutTest=True) == 204
    row = meta(api, version)
    assert row["status"] == "active" and row["activatedWithoutTest"] is True and row["testedAt"] is None
    assert row["activationReason"] == REASON
    assert meta(api, previous)["status"] == "retired"
    assert current_run(pipeline, "1003").id == before  # lo ya evaluado no cambia
    history = api.get(f"/api/admin/prompts/{version}").json()["history"]
    assert any(h["action"] == f"Activó la versión sin probar · Motivo: {REASON}" for h in history)
    with pipeline() as session:
        log = session.scalar(select(AccessLog).where(AccessLog.action == "prompt_activated_untested"))
        assert log is not None and log.details == REASON


def test_reason_is_required(api: TestClient) -> None:  # noqa: F811
    version = draft(api)
    response = api.post(f"/api/admin/prompts/{version}/activate", json={"reason": "  ", "withoutTest": True})
    assert response.status_code == 422
    assert response.json()["detail"]["errors"] == ["Escribe por qué la activas sin probar."]


def test_cannot_reuse_a_day_without_test(api: TestClient) -> None:  # noqa: F811
    version = draft(api)
    assert activate(api, version, withoutTest=True, applyDay=True) == 400


def test_not_while_a_test_is_running(api: TestClient) -> None:  # noqa: F811
    version = draft(api)
    api.post(f"/api/admin/prompts/{version}/evaluation", json={"confirm": True, "day": DAY})
    response = api.post(f"/api/admin/prompts/{version}/activate", json={"reason": REASON, "withoutTest": True})
    assert response.status_code == 409 and response.json()["detail"] == "test_running"


def test_tested_version_uses_the_normal_path(api: TestClient, pipeline: sessionmaker[Session]) -> None:  # noqa: F811
    version = draft(api)
    api.post(f"/api/admin/prompts/{version}/evaluation", json={"confirm": True, "day": DAY})
    prompt_evaluation.process_pending(pipeline, caller=fake_model)
    assert activate(api, version, withoutTest=True) == 422


def test_untested_version_can_be_rolled_back_to(api: TestClient) -> None:  # noqa: F811
    untested = draft(api)
    assert activate(api, untested, withoutTest=True) == 204
    newer = draft(api)
    assert activate(api, newer, withoutTest=True) == 204
    assert meta(api, untested)["status"] == "retired"
    assert activate(api, untested) == 204
    row = meta(api, untested)
    assert row["status"] == "active" and row["activatedWithoutTest"] is True


def test_active_untested_version_can_be_tested_later(api: TestClient) -> None:  # noqa: F811
    version = draft(api)
    assert activate(api, version, withoutTest=True) == 204
    started = api.post(f"/api/admin/prompts/{version}/evaluation", json={"confirm": True})
    # Sin llamadas de calibración en los datos sintéticos la rechaza por eso, ya no por el estado de la versión.
    assert started.json().get("detail") != "invalid_state", started.text
    assert meta(api, version)["status"] == "active"
