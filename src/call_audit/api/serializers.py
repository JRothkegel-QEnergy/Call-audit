"""Filas de la base → formas de frontend/src/lib/api/types.ts (camelCase).

Las reglas de visibilidad del diseño se aplican aquí, en el backend, y no en el front:
- D-24: el evaluador nunca recibe el veredicto ni el comentario del cliente.
- D-22: el prompt y la respuesta del modelo solo van a cuentas con el permiso view_model_io.
"""

import json
import logging
from datetime import datetime
from functools import cache
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session, object_session

from call_audit.catalog.detail import sheet_detail
from call_audit.config import ROOT, get_settings
from call_audit.persistence.models import Agent, Case, ModelRun, Note, Product, PromptVersion, Review, User
from call_audit.rubric import Rubric

logger = logging.getLogger(__name__)


def iso(value: datetime | None) -> str | None:
    return value.isoformat() if value else None


# Roles que ven el veredicto y el comentario del cliente y el panel del modelo (D-24, Cambio 12).
SEES_CLIENT = ("supervisor", "qubico_admin", "qubico_viewer", "qubico_verifier")


def user_out(user: User) -> dict:
    return {
        "id": user.id,
        "name": user.name,
        "email": user.email,
        "role": user.role,
        "permissions": user.permissions,
        "clientName": get_settings().client_name,
        "lastLoginAt": user.last_login_at.isoformat() if user.last_login_at else None,
        "company": {"id": user.company.id, "name": user.company.name} if user.company else None,
    }


def agent_name(raw: str) -> str:
    """El origen trae el usuario del discador ("KARINA.RECABARREN"); la UI muestra "Karina Recabarren"."""
    return " ".join(raw.replace(".", " ").replace("_", " ").split()).title()


def agent_out(agent: Agent) -> dict:
    return {"id": agent.id, "name": agent_name(agent.name), "team": agent.team}


def rubric_out(rubric: Rubric) -> dict:
    return {
        "id": rubric.id,
        "version": rubric.version,
        "blocks": [{"id": b.id, "name": b.name, "criterionIds": list(b.criteria)} for b in rubric.blocks],
        "criteria": {
            c.id: {
                "id": c.id,
                "name": c.description,
                "blockId": c.block,
                "critical": rubric.is_critical(c.id),
                **({"productSheetSection": c.product_sheet_section} if c.product_sheet_section else {}),
            }
            for c in rubric.criteria.values()
        },
    }


def current_run(case: Case) -> ModelRun | None:
    return next((r for r in case.runs if r.is_current), case.runs[0] if case.runs else None)


def case_summary(case: Case, rubric: Rubric, viewer: User) -> dict:
    run = current_run(case)
    findings = run.findings if run else []
    bad = [f for f in findings if f["verdict"] == "non_compliant"]
    return {
        "id": case.id,
        "callId": case.call_id,
        "callDate": case.call_date,
        "agent": agent_out(case.agent),
        "products": case.products,
        "engineVerdict": run.verdict if run else "uncertain",
        "sampleCompliant": False,
        "nonCompliantCount": len(bad),
        "uncertainCount": sum(f["verdict"] == "uncertain" for f in findings),
        "durationMs": case.duration_ms,
        "queuedAt": iso(case.queued_at),
        "status": case.status,
        "lockedBy": {"id": case.locked_by.id, "name": case.locked_by.name} if case.locked_by else None,
        "assignedEvaluatorId": case.assigned_evaluator_id,
        "hasCritical": any(f["criterionId"] in rubric.criteria and rubric.is_critical(f["criterionId"]) for f in bad),
        "externalQualityVerdict": case.external_verdict if viewer.role in SEES_CLIENT else None,
    }


def run_out(run: ModelRun, system_prompt: str | None) -> dict:
    """Sin system_prompt (corridas no vigentes) van solo el veredicto y la respuesta: el prompt pesa ~60 KB y el
    front por ahora muestra solo la corrida vigente."""
    return {
        "id": run.id,
        "model": run.model,
        "label": run.run_label,
        "promptVersion": run.prompt_version,
        "rubricVersion": run.rubric_version,
        "runAt": iso(run.run_at),
        "latencyMs": run.latency_ms,
        "costUsd": run.cost_usd,
        "verdict": run.verdict,
        "appliedRule": run.applied_rule,
        "inputData": run.input_data,
        "promptSections": [
            {"title": "System prompt", "text": system_prompt},
            {"title": "Mensaje de usuario", "text": run.user_prompt},
        ]
        if system_prompt is not None
        else [],
        "rawResponse": run.raw_response if run.error is None else {"error": run.error, "raw": run.raw_response},
    }


def note_out(note: Note) -> dict:
    return {
        "id": note.id,
        "caseId": note.case_id,
        "scope": note.scope,
        "criterionId": note.criterion_id,
        "text": note.text,
        "authorId": note.author_id,
        "authorName": note.author.name,
        "authorRole": note.author.role,
        "createdAt": iso(note.created_at),
        "editedAt": iso(note.edited_at),
    }


def review_out(review: Review) -> dict:
    return {
        "caseId": review.case_id,
        "evaluatorId": review.evaluator_id,
        "evaluatorName": review.evaluator.name,
        "items": review.items,
        "badTranscriptTurns": review.bad_transcript_turns,
        "finalVerdict": review.final_verdict,
        "reviewSeconds": review.review_seconds,
        "submittedAt": iso(review.submitted_at),
    }


def presigned_audio(recording: str) -> str | None:
    settings = get_settings()
    if not settings.s3_bucket:
        return None
    import boto3
    from botocore.exceptions import BotoCoreError, ClientError

    try:
        s3 = boto3.client("s3", region_name=settings.aws_region)
        return s3.generate_presigned_url(
            "get_object",
            Params={
                "Bucket": settings.s3_bucket,
                "Key": f"{settings.s3_prefix}{recording}.mp3",
                "ResponseContentType": "audio/mpeg",
            },
            ExpiresIn=settings.audio_url_ttl_sec,
        )
    except (BotoCoreError, ClientError):
        # Sin audio el caso se revisa igual (el front muestra "No pudimos cargar el audio"); no se cae el detalle.
        logger.exception("No se pudo firmar la URL del audio %s", recording)
        return None


@cache
def legacy_catalog() -> dict[str, dict]:
    """products.json por id: el catálogo que usa el pipeline cuando la base no tiene catálogo (pipeline.use_catalog)."""
    path = ROOT / "data" / "catalog" / "products.json"
    if not path.exists():
        return {}
    data = json.loads(path.read_text(encoding="utf-8"))
    return {p["id"]: p for p in data.get("products", []) if p.get("id")}


def sheet_detail_data(session: Session | None, sheet: dict) -> dict | None:
    """Ficha completa del catálogo que vio la IA (11-ficha-completa.md, K6). Con versión registrada, esa versión; en
    casos anteriores al registro de versiones, la vigente del mismo producto; sin catálogo en la base, products.json."""
    catalog_id = sheet.get("catalogId") or sheet.get("productId")
    if session and catalog_id:
        product = session.get(Product, catalog_id)
        if product:
            version = sheet.get("version") or product.current_version
            found = next((v for v in product.versions if v.version == version), None)
            return found.data if found else None
        if session.scalar(select(func.count()).select_from(Product)):
            return None
    return legacy_catalog().get(sheet.get("productId") or "")


def product_sheets_out(case: Case) -> list[dict]:
    """Fichas del caso con la versión usada en la validación y la vigente hoy (Cambio 11, R-11.1), y la ficha completa
    del catálogo en `detail`."""
    session = object_session(case)
    out = []
    for sheet in case.product_sheets or []:
        sheet = dict(sheet)
        product = session.get(Product, sheet["catalogId"]) if session and sheet.get("catalogId") else None
        sheet.setdefault("version", None)
        sheet["latestVersion"] = product.current_version if product else None
        data = sheet_detail_data(session, sheet)
        sheet["detail"] = sheet_detail(data) if data else sheet.get("detail") or []
        out.append(sheet)
    return out


def customer_out(case: Case) -> dict | None:
    """Ficha del cliente desde la metadata (Cambio 13). La ven todos los roles, sin enmascarar (D-41, D-44)."""
    data = (case.call_metadata or {}).get("customer")
    if not data:
        return None
    keys = {"full_name": "fullName", "rut": "rut", "birth_date": "birthDate", "email": "email", "phone": "phone"}
    return {api: data.get(key) for key, api in keys.items()} | {"flow": data.get("flow")}


def typification_out(case: Case) -> dict[str, Any] | None:
    """Qué tipificó el ejecutivo (09-info-llamada-y-tipificacion.md): gestión, motivo de renuncia y si el sistema la
    asumió porque el lote no la traía. None si la llamada no trae tipificación."""
    return typification_data(case.call_metadata)


def typification_data(metadata: dict[str, Any] | None) -> dict[str, Any] | None:
    items = (metadata or {}).get("typification") or []
    if not items:
        return None
    t = items[0]
    outcome = (t.get("outcome") or "").strip()
    return {
        "outcome": None if outcome in ("", "NO INFORMADA") else outcome,
        "reason": (t.get("reason") or "").strip() or None,
        "assumed": bool(t.get("assumed")),
        "musANeto": t.get("mus_a_neto"),
    }


def case_detail(
    case: Case,
    rubric: Rubric,
    viewer: User,
    review: Review | None,
    notes: list[Note],
    prompts: dict[str, PromptVersion],
) -> dict[str, Any]:
    run = current_run(case)
    is_supervisor = viewer.role in SEES_CLIENT
    runs: list[dict] = []
    if "view_model_io" in viewer.permissions:
        # La vigente primero (types.ts: "la primera es la vigente").
        ordered = sorted(case.runs, key=lambda r: (not r.is_current, r.model, r.run_label))
        runs = [
            run_out(
                r, (prompts[r.prompt_version].system_text if r.prompt_version in prompts else "") if i == 0 else None
            )
            for i, r in enumerate(ordered)
        ]
    return case_summary(case, rubric, viewer) | {
        "audioUrl": presigned_audio(case.recording),
        "transcript": case.transcript,
        "findings": run.findings if run else [],
        "productSheets": product_sheets_out(case),
        "customer": customer_out(case),
        "typification": typification_out(case),
        "modelRuns": runs,
        "rubricId": rubric.id,
        "rubricVersion": rubric.version,
        "review": review_out(review) if review else None,
        "notes": [note_out(n) for n in notes],
        "externalItemVerdicts": None,
        "externalComment": case.external_comment if is_supervisor else None,
        "externalQualityObservation": (case.call_metadata or {}).get("quality_observation") if is_supervisor else None,
    }
