"""Prueba de una versión del prompt sobre un día de llamadas y su aplicación al activar
(docs/ux/admin-prompt-metrics/26-prueba-sobre-un-dia-especificacion.md). Sin IA salvo la prueba misma, que corre el
worker con `prompt_evaluation.run_evaluation`.

- La prueba (purpose "day") manda a la versión nueva el mismo mensaje que vio la evaluación vigente de cada llamada
  del día, con el modelo del pipeline, y guarda la respuesta completa. No crea corridas ni toca la cola.
- Al activar, `promote` deja esas respuestas como la evaluación vigente de las llamadas que nadie ha empezado a
  evaluar y cuya evaluación no cambió desde la prueba (§2.3). La anterior no se borra.
- Lo que no estaba en la prueba se evalúa aparte (purpose "apply") y cada lote se aplica con las mismas reglas.
"""

import re
from collections import Counter, defaultdict
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session, defer

from call_audit import doubts
from call_audit.config import get_settings
from call_audit.evidence import with_evidence
from call_audit.persistence.models import (
    Case,
    DailyReport,
    ModelRun,
    PipelineRun,
    PromptEvaluation,
    PromptVersion,
    Review,
    User,
)
from call_audit.prompt_registry import add_history
from call_audit.rubric import Rubric, load_rubric

# Etiqueta de las corridas del pipeline ("v3.2 automático", call_audit.ingestion.pipeline.LABEL_SUFFIX). Las llamadas
# del golden set importadas del bench no la llevan, así que no entran en la prueba sobre un día.
AUTOMATIC = "automático"
DAYS_SHOWN = 14
MISSING_GROUPS = 7
MONTHS = "enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split()
TURN = re.compile(r"^\[\d{2}:\d{2}(?::\d{2})?\] (?:AGENTE|CLIENTE): (.*)$")


def now() -> datetime:
    return datetime.now(UTC)


def day_label(day: str) -> str:
    """«4 de diciembre», como en la UI."""
    year, month, dom = day.split("-")
    return f"{int(dom)} de {MONTHS[int(month) - 1]}"


def automatic_runs() -> Any:
    """Llamadas con evaluación vigente del pipeline y su mensaje guardado (lo que se vuelve a mandar)."""
    return (
        select(Case, ModelRun)
        .join(ModelRun, ModelRun.case_id == Case.id)
        .where(ModelRun.is_current.is_(True), ModelRun.run_label.endswith(f" {AUTOMATIC}"), ModelRun.user_prompt != "")
        .options(defer(Case.transcript), defer(ModelRun.user_prompt), defer(ModelRun.raw_response))
    )


def day_cases(session: Session, day: str) -> list[tuple[Case, ModelRun]]:
    return list(session.execute(automatic_runs().where(Case.call_date == day).order_by(Case.call_id)))


def reviewed_ids(session: Session, ids: list[str]) -> set[str]:
    return set(session.scalars(select(Review.case_id).where(Review.case_id.in_(ids)))) if ids else set()


def taken(case: Case, reviewed: set[str]) -> bool:
    """Una persona ya la evaluó o la está evaluando: no se toca (AF3, igual que doubts.settle_pending)."""
    return case.status != "pending" or case.locked_by_id is not None or case.id in reviewed


def days(session: Session, version: str, limit: int = DAYS_SHOWN) -> list[dict[str, Any]]:
    """Los últimos días con llamadas que se pueden probar, el más reciente primero (§4.1)."""
    rows = session.execute(
        select(Case.call_date, Case.id, Case.status, Case.locked_by_id, ModelRun.prompt_version)
        .join(ModelRun, ModelRun.case_id == Case.id)
        .where(ModelRun.is_current.is_(True), ModelRun.run_label.endswith(f" {AUTOMATIC}"), ModelRun.user_prompt != "")
    ).all()
    by_day: dict[str, list] = defaultdict(list)
    for row in rows:
        by_day[row.call_date].append(row)
    chosen = sorted(by_day, reverse=True)[:limit]
    ids = [r.id for d in chosen for r in by_day[d]]
    reviewed = reviewed_ids(session, ids)
    tested: dict[str, list[str]] = defaultdict(list)
    for ev in session.scalars(
        select(PromptEvaluation)
        .options(defer(PromptEvaluation.results))
        .where(
            PromptEvaluation.version == version, PromptEvaluation.purpose == "day", PromptEvaluation.status == "done"
        )
    ):
        if ev.day and ev.finished_at:
            tested[ev.day].append(ev.finished_at.isoformat())
    out = []
    for day in chosen:
        calls = by_day[day]
        out.append(
            {
                "day": day,
                "label": day_label(day),
                "calls": len(calls),
                "reviewed": sum(
                    1 for r in calls if r.status != "pending" or r.locked_by_id is not None or r.id in reviewed
                ),
                "versions": dict(Counter(r.prompt_version for r in calls).most_common()),
                "testedOn": sorted(tested.get(day, [])),
            }
        )
    return out


def estimate_day(session: Session, day: str) -> dict[str, Any]:
    from call_audit import prompt_evaluation

    model = get_settings().pipeline_model
    return {**prompt_evaluation.cost_estimate(session, model, len(day_cases(session, day))), "day": day}


def running(session: Session, version: str) -> PromptEvaluation | None:
    """La prueba de la versión en cola o corriendo, de cualquier tipo: una a la vez (§2.2)."""
    return session.scalar(
        select(PromptEvaluation)
        .options(defer(PromptEvaluation.results))
        .where(
            PromptEvaluation.version == version,
            PromptEvaluation.status.in_(("queued", "running")),
            PromptEvaluation.purpose.is_(None) | PromptEvaluation.purpose.in_(("test", "day", "apply")),
        )
    )


def latest_day(session: Session, version: str, done: bool = False) -> PromptEvaluation | None:
    query = select(PromptEvaluation).where(PromptEvaluation.version == version, PromptEvaluation.purpose == "day")
    if done:
        query = query.where(PromptEvaluation.status == "done")
    return session.scalar(query.order_by(PromptEvaluation.created_at.desc()))


def latest_apply(session: Session, version: str) -> PromptEvaluation | None:
    return session.scalar(
        select(PromptEvaluation)
        .where(PromptEvaluation.version == version, PromptEvaluation.purpose == "apply")
        .order_by(PromptEvaluation.created_at.desc())
    )


def start_day(session: Session, row: PromptVersion, actor: User, day: str) -> PromptEvaluation:
    if row.status not in ("draft", "test_failed", "tested", "retired"):
        raise ValueError("invalid_state")
    if running(session, row.version) is not None:
        raise ValueError("test_running")
    cases = day_cases(session, day)
    if not cases:
        raise ValueError("no_day_calls")
    est = estimate_day(session, day)
    evaluation = PromptEvaluation(
        version=row.version,
        model=est["model"],
        requested_by_id=actor.id,
        case_ids=[c.id for c, _ in cases],
        estimated_cost_usd=est["totalUsd"],
        results=[],
        purpose="day",
        day=day,
    )
    session.add(evaluation)
    if row.status in ("draft", "test_failed"):
        row.status = "testing"
    add_history(row, actor.name, f"Inició la prueba sobre el {day_label(day)} · {len(cases)} llamadas")
    session.flush()
    return evaluation


# --- Resultado de cada llamada --------------------------------------------------------------------------------------


def fails_of(findings: list[dict]) -> list[int]:
    return sorted(f["criterionId"] for f in findings or [] if f.get("verdict") == "non_compliant")


def settled_result(scored: dict[str, Any], rubric: Rubric) -> dict[str, Any]:
    """Lo dudoso pasa a cumple o no cumple con la regla del pipeline (doubts.settle), para comparar igual que él."""
    run = ModelRun(
        verdict=scored["verdict"],
        findings=scored["findings"],
        raw_response=scored["raw"],
        error=None,
        minor_only=scored["minorOnly"],
        applied_rule=scored["appliedRule"],
    )
    if not doubts.settle(run, rubric):
        return scored
    return scored | {
        "verdict": run.verdict,
        "findings": run.findings,
        "failCriteria": fails_of(run.findings),
        "uncertainCriteria": sorted(f["criterionId"] for f in run.findings if f["verdict"] == "uncertain"),
        "minorOnly": run.minor_only,
        "appliedRule": run.applied_rule,
    }


def base_of(run: ModelRun) -> dict[str, Any]:
    return {
        "baseRunId": run.id,
        "baseVersion": run.prompt_version,
        "baseVerdict": run.verdict,
        "baseFailCriteria": fails_of(run.findings),
    }


def change_of(r: dict) -> str:
    """all | to_compliant | to_non_compliant | criteria | same."""
    if r["verdict"] != r["baseVerdict"]:
        if r["verdict"] == "compliant":
            return "to_compliant"
        if r["verdict"] == "non_compliant":
            return "to_non_compliant"
        return "verdict"
    return "criteria" if r.get("failCriteria") != r.get("baseFailCriteria") else "same"


def day_metrics(results: list[dict]) -> dict[str, Any]:
    ok = [r for r in results if not r.get("error")]
    verdicts = ("compliant", "non_compliant", "uncertain")
    base = Counter(r["baseVerdict"] for r in ok)
    new = Counter(r["verdict"] for r in ok)
    changes = Counter(change_of(r) for r in ok)
    base_fails = Counter(c for r in ok for c in r.get("baseFailCriteria", []))
    new_fails = Counter(c for r in ok for c in r.get("failCriteria", []))
    criteria = sorted(set(base_fails) | set(new_fails))
    rated = [r for r in ok if r.get("app") in ("compliant", "non_compliant")]
    latencies = [r["latencyMs"] for r in ok if r.get("latencyMs")]
    return {
        "kind": "day",
        "calls": len(results),
        "errors": len(results) - len(ok),
        "verdicts": [{"verdict": v, "base": base.get(v, 0), "next": new.get(v, 0)} for v in verdicts],
        "changed": changes["to_compliant"] + changes["to_non_compliant"] + changes["verdict"],
        "toCompliant": changes["to_compliant"],
        "toNonCompliant": changes["to_non_compliant"],
        "criteriaOnly": changes["criteria"],
        "byCriterion": sorted(
            (
                {"criterionId": c, "base": base_fails.get(c, 0), "next": new_fails.get(c, 0)}
                for c in criteria
                if base_fails.get(c, 0) or new_fails.get(c, 0)
            ),
            key=lambda x: (-abs(x["next"] - x["base"]), x["criterionId"]),
        ),
        "evaluator": {
            "n": len(rated),
            "baseMatch": sum(r["baseVerdict"] == r["app"] for r in rated),
            "nextMatch": sum(r["verdict"] == r["app"] for r in rated),
        }
        if rated
        else None,
        "costUsd": round(sum(r.get("cost", 0) for r in results), 6),
        "costPerCallUsd": round(sum(r.get("cost", 0) for r in results) / len(results), 6) if results else 0.0,
        "latencyMsAvg": round(sum(latencies) / len(latencies)) if latencies else 0,
    }


def call_rows(session: Session, evaluation: PromptEvaluation, change: str = "all") -> list[dict[str, Any]]:
    """Las llamadas que cambian (§4.4): de veredicto o solo de criterios. `change` filtra."""
    rows = [
        r
        for r in evaluation.results or []
        if not r.get("error") and change_of(r) != "same" and (change == "all" or change_of(r) == change)
    ]
    cases = {
        c.id: c
        for c in session.scalars(
            select(Case).options(defer(Case.transcript)).where(Case.id.in_([r["caseId"] for r in rows]))
        )
    }
    out = []
    for r in rows:
        case = cases.get(r["caseId"])
        before, after = set(r.get("baseFailCriteria", [])), set(r.get("failCriteria", []))
        out.append(
            {
                "caseId": r["caseId"],
                "callId": case.call_id if case else None,
                "agent": case.agent.name if case and case.agent else None,
                "baseVerdict": r["baseVerdict"],
                "verdict": r["verdict"],
                "change": change_of(r),
                "stopsFailing": sorted(before - after),
                "startsFailing": sorted(after - before),
                "app": r.get("app"),
            }
        )
    order = {"to_compliant": 0, "to_non_compliant": 1, "verdict": 2, "criteria": 3}
    return sorted(out, key=lambda x: (order.get(x["change"], 9), x["callId"] or ""))


# --- Aplicar al activar ----------------------------------------------------------------------------------------------


def eligibility(session: Session, evaluation: PromptEvaluation) -> dict[str, str]:
    """Por llamada de la prueba: "ok" si se puede dejar con la versión; si no, el motivo (§2.3). Se calcula ahora,
    no con lo que había al probar."""
    results = {r["caseId"]: r for r in evaluation.results or []}
    ids = list(results)
    current = {
        case.id: (case, run)
        for case, run in session.execute(
            select(Case, ModelRun)
            .join(ModelRun, ModelRun.case_id == Case.id)
            .where(Case.id.in_(ids), ModelRun.is_current.is_(True))
            .options(defer(Case.transcript), defer(ModelRun.user_prompt), defer(ModelRun.raw_response))
        )
    }
    reviewed = reviewed_ids(session, ids)
    out = {}
    for cid, r in results.items():
        case, run = current.get(cid, (None, None))
        if r.get("error") or "raw" not in r:
            out[cid] = "error"
        elif case is None or taken(case, reviewed):
            out[cid] = "reviewed"
        elif run.id != r.get("baseRunId"):
            out[cid] = "changedSince"
        else:
            out[cid] = "ok"
    return out


def missing_groups(session: Session, evaluation: PromptEvaluation) -> list[dict[str, Any]]:
    """Llamadas que no estaban en la prueba y quedarían con otra versión (AF4, §2.4): del mismo día, las que
    llegaron después; de días posteriores, las procesadas después de terminar la prueba."""
    from call_audit import prompt_evaluation

    tested = set(evaluation.case_ids or [])
    finished = evaluation.finished_at
    candidates = [
        (case, run)
        for case, run in session.execute(automatic_runs().where(Case.call_date >= evaluation.day))
        if case.id not in tested
        and run.prompt_version != evaluation.version
        and (case.call_date == evaluation.day or (finished is not None and aware(run.run_at) > aware(finished)))
    ]
    reviewed = reviewed_ids(session, [c.id for c, _ in candidates])
    by_day: dict[str, list[str]] = defaultdict(list)
    for case, _ in candidates:
        if not taken(case, reviewed):
            by_day[case.call_date].append(case.id)
    per_call = prompt_evaluation.cost_estimate(session, evaluation.model, 1)["perCallUsd"]
    return [
        {
            "day": day,
            "label": day_label(day),
            "calls": len(ids),
            "sameDay": day == evaluation.day,
            "totalUsd": round(per_call * len(ids), 4) if per_call is not None else None,
            "_ids": ids,
        }
        for day, ids in sorted(by_day.items())
    ]


def aware(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=UTC)


def activation_preview(session: Session, version: str) -> dict[str, Any]:
    """Lo que pasaría al activar (§5.2): se calcula al abrir el diálogo."""
    from call_audit import prompt_evaluation

    reference = prompt_evaluation.latest(session, version, light=True)
    out: dict[str, Any] = {
        "referenceTested": reference is not None and reference.status == "done",
        "pipelineModel": get_settings().pipeline_model,
        "dayTest": None,
    }
    evaluation = latest_day(session, version, done=True)
    if evaluation is None:
        return out
    reasons = eligibility(session, evaluation)
    results = {r["caseId"]: r for r in evaluation.results or []}
    eligible = [results[cid] for cid, reason in reasons.items() if reason == "ok"]
    skipped = Counter(reason for reason in reasons.values() if reason != "ok")
    groups = missing_groups(session, evaluation)
    report = session.scalar(select(DailyReport.id).where(DailyReport.call_date == evaluation.day).limit(1))
    out["dayTest"] = {
        "id": evaluation.id,
        "day": evaluation.day,
        "label": day_label(evaluation.day),
        "calls": len(evaluation.case_ids or []),
        "model": evaluation.model,
        "modelMatches": evaluation.model == get_settings().pipeline_model,
        "baseVersions": dict(Counter(r["baseVersion"] for r in results.values() if r.get("baseVersion"))),
        "eligible": len(eligible),
        "toCompliant": sum(change_of(r) == "to_compliant" for r in eligible),
        "toNonCompliant": sum(change_of(r) == "to_non_compliant" for r in eligible),
        "skipped": {k: skipped.get(k, 0) for k in ("reviewed", "changedSince", "error")},
        "reportGenerated": report is not None,
        "pipelineRunning": session.scalar(select(PipelineRun.id).where(PipelineRun.status == "running").limit(1))
        is not None,
        "missing": [{k: v for k, v in g.items() if k != "_ids"} for g in groups[:MISSING_GROUPS]],
        "moreMissingDays": max(0, len(groups) - MISSING_GROUPS),
    }
    return out


def unmasker_for(user_prompt: str, turns: list[dict]) -> Any:
    """Las citas y comentarios de la IA se escribieron sobre la transcripción enmascarada del mensaje: se muestran con
    el texto original, como en el pipeline (import_bench.Unmasker). Si los turnos no calzan, quedan como vienen."""
    from call_audit.ingestion.import_bench import Unmasker

    masked = [
        m.group(1) for line in user_prompt.split("## Transcripción", 1)[-1].splitlines() if (m := TURN.match(line))
    ]
    shown = [t.get("text", "") for t in turns]
    if len(masked) != len(shown) or masked == shown:
        return None
    try:
        return Unmasker(masked, shown)
    except ValueError:
        return None


def new_run(case: Case, base: ModelRun, result: dict, version: str, model: str, rubric: Rubric) -> ModelRun:
    """La corrida de la versión con la respuesta de la prueba, armada igual que la del pipeline (import_model_run)."""
    import real_calls

    from call_audit import prompt_evaluation
    from call_audit.ingestion.import_bench import VERDICTS, applied_rule, findings_from

    audit = result["raw"]
    holds = (case.call_metadata or {}).get("holds_sec") or []
    transcript_text = base.user_prompt.split("## Transcripción", 1)[-1]
    verdict, bad, unsure = real_calls.verdict(
        audit,
        real_calls.unevaluable_for({"TIPIFICACION": prompt_evaluation.typification(base)}),
        holds=holds,
        minor=set(rubric.minor),
        hold_limit=rubric.hold_limit_sec,
    )
    minor_only = real_calls.minor_only(bad, set(rubric.minor))
    findings = findings_from(audit, transcript_text, holds, rubric, unmasker_for(base.user_prompt, case.transcript))
    # La espera (motivo 1) no depende del prompt: queda la de la evaluación anterior, que tiene su posición en el audio.
    hold = next((f for f in base.findings or [] if f["criterionId"] == 1), None)
    if hold is not None:
        findings = [hold if f["criterionId"] == 1 else f for f in findings]
    label = f"v{version} {AUTOMATIC}"
    run = next((r for r in case.runs if r.model == model and r.run_label == label), None)
    if run is None:
        run = ModelRun(model=model, run_label=label)
        case.runs.append(run)
    run.prompt_version = version
    run.rubric_version = rubric.version
    run.run_at = now()
    run.latency_ms = int(result.get("latencyMs") or 0)
    run.cost_usd = float(result.get("cost") or 0)
    run.verdict = VERDICTS[verdict]
    run.minor_only = minor_only
    run.applied_rule = applied_rule(verdict, bad, unsure, minor_only)
    run.findings = with_evidence(findings, audit, case.transcript or [])
    run.raw_response = audit
    run.error = None
    run.input_data = base.input_data
    run.user_prompt = base.user_prompt
    run.catalog_refs = base.catalog_refs
    doubts.settle(run, rubric)
    return run


def promote(session: Session, evaluation: PromptEvaluation, case_ids: list[str] | None = None) -> dict[str, str]:
    """Deja como vigente la respuesta de la prueba en las llamadas elegibles (§2.5). Devuelve el motivo por llamada:
    "applied" o el de `eligibility`. La corrida anterior queda, sin ser la vigente; el costo es el que ya se pagó en la
    prueba (la prueba no crea corridas, así que no se cuenta dos veces)."""
    reasons = eligibility(session, evaluation)
    if case_ids is not None:
        reasons = {cid: reasons[cid] for cid in case_ids if cid in reasons}
    results = {r["caseId"]: r for r in evaluation.results or []}
    rubric = load_rubric(get_settings().rubric_path)
    for cid, reason in reasons.items():
        if reason != "ok":
            continue
        case = session.get(Case, cid)
        base = next(r for r in case.runs if r.is_current)
        run = new_run(case, base, results[cid], evaluation.version, evaluation.model, rubric)
        base.is_current = False
        run.is_current = True
        reasons[cid] = "applied"
    session.flush()
    return reasons


def start_apply(
    session: Session, row: PromptVersion, actor: User, evaluation: PromptEvaluation, days_chosen: list[str]
) -> PromptEvaluation | None:
    """Evalúa con la versión las llamadas que no estaban en la prueba de los días elegidos (AF4)."""
    from call_audit import prompt_evaluation

    groups = [g for g in missing_groups(session, evaluation) if g["day"] in set(days_chosen)]
    ids = [cid for g in groups for cid in g["_ids"]]
    if not ids:
        return None
    per_call = prompt_evaluation.cost_estimate(session, evaluation.model, 1)["perCallUsd"]
    apply = PromptEvaluation(
        version=row.version,
        model=evaluation.model,
        requested_by_id=actor.id,
        case_ids=ids,
        estimated_cost_usd=round(per_call * len(ids), 4) if per_call is not None else None,
        results=[],
        purpose="apply",
        day=evaluation.day,
        source_evaluation_id=evaluation.id,
    )
    session.add(apply)
    listed = ", ".join(g["label"] for g in groups)
    add_history(
        row, actor.name, f"Evalúa con v{row.version} {len(ids)} llamadas que no estaban en la prueba ({listed})"
    )
    session.flush()
    return apply
