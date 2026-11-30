"""Verificación caso a caso del mosaico (docs/ux/admin-prompt-metrics/04-verificacion-propuesta.md).

Sin IA. Una persona revisa cada desacuerdo (motivo de una llamada en que la IA y la planilla no marcan lo mismo, o en
que la IA quedó dudosa) y registra quién tenía razón. Se guarda la respuesta correcta del motivo, no "quién ganó", así
que el mismo registro sirve para cualquier versión del prompt (H-15): en cada versión se recalcula si su IA acertó.
"""

from __future__ import annotations

import hashlib
import math
from collections import Counter
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from call_audit import accounts, agreement, golden_split
from call_audit.config import get_settings
from call_audit.persistence.models import (
    Case,
    DisagreementVerification,
    DiscrepancyPattern,
    PromptEvaluation,
    User,
    now,
)
from call_audit.rubric import load_rubric

OUTCOMES = ("ai_error", "reviewer_error", "ambiguous", "missing_info")
# Criterios en que Qubyt y la planilla coinciden (20-verificar-criterios-en-acuerdo, Y2 A): los dos tienen razón o
# los dos se equivocaron (lo correcto era lo contrario).
OUTCOMES_AGREE = ("both_right", "both_wrong")
# Orden por columna de las bandejas (19-resumen-avance-y-orden-bandejas, X4-X5 A).
SORTS = ("date", "reviewed", "ai", "reviewer", "final", "call")
VERDICT_RANK = {"compliant": 0, "uncertain": 1, "non_compliant": 2}
SEGMENTS = ("promptFn", "promptFp", "reviewer", "undecided", "agree")
TO_VERIFY = ("fn", "fp", "undecided")
# Listas que no son una parte del mosaico (05-numeros-propuesta.md §3, §7): el lado de la falsa alarma o del rechazo no
# detectado (amarillo o rojo + el azul de ese lado), o todos los desacuerdos de un motivo.
SIDES = ("fp", "fn")
# Partes de "agree" según si también coinciden los motivos de rechazo (15-acuerdo-en-motivos-brief.md §8).
AGREE_PARTS = {"agreePass": "bothPass", "agreeSame": "same", "agreePartial": "partial", "agreeNone": "none"}
# "all": todas las llamadas, para la lista de cada verificador (13-rol-verificador).
LISTS = (*SEGMENTS, *SIDES, *AGREE_PARTS, "disagree", "all")


def matches(row: dict, segment: str, criterion: int | None = None) -> bool:
    """¿La llamada entra en la lista? Con `criterion`, solo las que tienen un desacuerdo en ese motivo (del lado
    `fp`/`fn` si se pide); sin él, la parte del mosaico o el lado de la llamada."""
    if segment in AGREE_PARTS:
        inside = row["segment"] == "agree" and row.get("reasonMatch") == AGREE_PARTS[segment]
        return inside and (criterion is None or matches(row, "disagree", criterion))
    if criterion is not None:
        # En la lista «all» (16-lista-verificador-por-motivo, L2 A) también entran las dudosas: hay que verificarlas.
        kinds = (segment,) if segment in SIDES else TO_VERIFY if segment == "all" else SIDES
        return any(i["criterionId"] == criterion and i["kind"] in kinds for i in row["items"])
    if segment in SIDES:
        side = "promptFp" if segment == "fp" else "promptFn"
        reviewer_side = PASS if segment == "fp" else FAIL
        return row["segment"] == side or (row["segment"] == "reviewer" and row["result"]["external"] == reviewer_side)
    if segment == "disagree":
        return any(i["kind"] in SIDES for i in row["items"])
    if segment == "all":
        return True
    return row["segment"] == segment


FAIL, PASS = agreement.FAIL, agreement.PASS


def wilson(k: int, n: int, z: float = 1.96) -> list[float] | None:
    """Intervalo de Wilson al 95 % de k/n, en proporción. None sin datos."""
    if n == 0:
        return None
    p = k / n
    den = 1 + z * z / n
    mid = (p + z * z / (2 * n)) / den
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / den
    return [max(0.0, mid - half), min(1.0, mid + half)]


def order_key(evaluation_id: str, segment: str, case_id: str) -> str:
    """Orden aleatorio fijo por prueba y parte (G4): igual para todos y estable entre visitas."""
    return hashlib.sha256(f"{evaluation_id}:{segment}:{case_id}".encode()).hexdigest()


def reviewer_value(result: dict, criterion_id: int) -> str:
    return FAIL if criterion_id in {int(x) for x in result.get("externalFails") or []} else PASS


def correct_for(outcome: str, reviewer: str) -> str | None:
    if outcome in ("ai_error", "both_right"):
        return reviewer
    if outcome in ("reviewer_error", "both_wrong"):
        return PASS if reviewer == FAIL else FAIL
    return None


# --- Lectura -------------------------------------------------------------------------------------------------------


def evaluation_rows(session: Session, evaluation: PromptEvaluation) -> tuple[list[dict], list[DiscrepancyPattern]]:
    """Filas por llamada de la prueba (las mismas que el mosaico) y los patrones de su análisis de causa."""
    results = evaluation.results or []
    ids = [r["caseId"] for r in results]
    call_ids = dict(session.execute(select(Case.id, Case.call_id).where(Case.id.in_(ids))).all()) if ids else {}
    run = agreement.attribution_of(session, evaluation)
    patterns = (
        list(session.scalars(select(DiscrepancyPattern).where(DiscrepancyPattern.analysis_id == run.id)))
        if run is not None and run.status == "done"
        else []
    )
    rows = agreement.call_rows(results, call_ids, agreement.blue_cases(patterns), golden_split.layer2_criteria())
    for row in rows:
        row["order"] = order_key(evaluation.id, row["segment"], row["caseId"])
    rows.sort(key=lambda r: r["order"])
    return rows, patterns


def records_for(
    session: Session, case_ids: list[str], version: str | None = None
) -> dict[tuple[str, int], DisagreementVerification]:
    """Registros de calibración de las llamadas. Con `version`, solo los hechos en esa versión (ver `own_version`)."""
    if not case_ids:
        return {}
    query = select(DisagreementVerification).where(DisagreementVerification.case_id.in_(case_ids))
    if version is not None:
        query = query.where(DisagreementVerification.version_at == version)
    return {(v.case_id, v.criterion_id): v for v in session.scalars(query)}


def own_version(evaluation: Any) -> str | None:
    """En la corrida completa (la calibración) cada versión parte de cero: solo cuentan los registros hechos en ella
    (pedido 2026-11-24, «Solo esta versión»). En las pruebas del admin se siguen reutilizando los de otras versiones
    (H-15)."""
    return evaluation.version if getattr(evaluation, "purpose", None) == "full" else None


def effective(record: DisagreementVerification | None, reviewer: str, agree: bool = False) -> tuple[str | None, bool]:
    """Salida vigente del registro frente a la planilla de hoy, y si quedó vieja (la planilla cambió). En un criterio en
    acuerdo (`agree`) se lee como «los dos tienen razón» o «los dos se equivocaron»; en un desacuerdo, como error de
    Qubyt o del evaluador. Así un registro hecho en otra versión se rotula bien en esta."""
    if record is None:
        return None, False
    stale = record.reviewer_fail_at != (reviewer == FAIL)
    if stale:
        return None, True
    if record.correct is None:
        return (None if agree else record.outcome), False
    if agree:
        return ("both_right" if record.correct == reviewer else "both_wrong"), False
    return ("ai_error" if record.correct == reviewer else "reviewer_error"), False


def calibration_of(record: DisagreementVerification | None, reviewer: str) -> str | None:
    """Veredicto de calibración vigente del criterio (23-modulo-de-calibracion): `compliant` / `non_compliant`, o None
    si no hay registro o quedó viejo. Los registros antiguos «Ambiguo» / «Falta información» se leen como No cumple
    (AB5)."""
    if record is None or record.reviewer_fail_at != (reviewer == FAIL):
        return None
    if record.correct is not None:
        return record.correct
    return FAIL if record.outcome in ("ambiguous", "missing_info") else correct_for(record.outcome, reviewer)


def rejected_chips(row: dict, records: dict) -> list[dict]:
    """Chips de la columna «Criterios rechazados» (23, AB3-AB4): `qubyt` (solo Qubyt rechaza, azul), `reviewer` (solo el
    evaluador, amarillo; incluye los que Qubyt dejó sin veredicto y el evaluador rechaza), `both` (los dos, verde) y
    `calibrated` (los dos aprobaban y la calibración dijo No cumple, gris). Cada uno con su `calibration`."""
    out = []
    for item in row["items"]:
        cid = item["criterionId"]
        reviewer = reviewer_value(row["result"], cid)
        calibration = calibration_of(records.get((row["caseId"], cid)), reviewer)
        kind = {"fp": "qubyt", "fn": "reviewer"}.get(item["kind"])
        if item["kind"] == "undecided" and reviewer == FAIL:
            kind = "reviewer"
        elif item["kind"] == "agree":
            kind = "both" if reviewer == FAIL else ("calibrated" if calibration == FAIL else None)
        if kind is not None:
            out.append({"criterionId": cid, "kind": kind, "calibration": calibration})
    return out


def final_verdict(chips: list[dict]) -> str:
    """Veredicto final de la llamada tras la calibración (23 §7, AE15): No cumple si algún criterio quedó No cumple (el
    registro del calibrador o, sin registro, el rechazo coincidente de Qubyt y el evaluador); si no, Cumple."""
    failed = any(c["calibration"] == FAIL or (c["calibration"] is None and c["kind"] == "both") for c in chips)
    return FAIL if failed else "compliant"


def call_status(outcomes: list[str | None], both_wrong: int = 0) -> str:
    """§4.3: none (sin desacuerdos), ai_wrong, pending, confirmed, inconclusive. Un criterio en acuerdo rechazado
    (`both_wrong`, 20 Y4 A) cuenta como error de Qubyt y deja la llamada revisada aunque no tenga desacuerdos (Y5 A)."""
    if not outcomes:
        return "ai_wrong" if both_wrong else "none"
    if "ai_error" in outcomes or both_wrong:
        return "ai_wrong"
    if None in outcomes:
        return "pending"
    if all(o == "reviewer_error" for o in outcomes):
        return "confirmed"
    return "inconclusive"


def disagreements(row: dict, records: dict) -> list[dict]:
    out = []
    for item in row["items"]:
        if item["kind"] not in TO_VERIFY:
            continue
        cid = item["criterionId"]
        outcome, stale = effective(records.get((row["caseId"], cid)), reviewer_value(row["result"], cid))
        out.append({**item, "outcome": outcome, "stale": stale})
    return out


def rejected_agreements(row: dict, records: dict) -> int:
    """Criterios en acuerdo que el verificador marcó «los dos se equivocaron» (20, Y2 A)."""
    total = 0
    for item in row["items"]:
        if item["kind"] != "agree":
            continue
        cid = item["criterionId"]
        outcome, _ = effective(records.get((row["caseId"], cid)), reviewer_value(row["result"], cid), agree=True)
        total += outcome == "both_wrong"
    return total


def row_status(row: dict, records: dict) -> str:
    return call_status([d["outcome"] for d in disagreements(row, records)], rejected_agreements(row, records))


def has_uncalibrated(row: dict, records: dict) -> bool:
    """¿Le queda algún criterio por calibrar (desacuerdo o Qubyt sin veredicto, sin registro vigente)? Una llamada sigue
    «Por calibrar» hasta calibrarlos todos, aunque un registro ya diga que Qubyt se equivocó (pedido 2026-11-24)."""
    return any(d["outcome"] is None for d in disagreements(row, records))


def tray_facets(
    session: Session,
    evaluation: PromptEvaluation,
    rejected: int | None,
    ai_verdict: str | None,
    reviewer_verdict: str | None,
) -> tuple[set[str], dict[str, Any]]:
    """Filtros de las bandejas del calibrador (21 Z1 A, 23 AB3): criterio rechazado (de Qubyt, del evaluador o de los
    dos: los chips de `rejected_chips`), veredicto de Qubyt y veredicto del evaluador.

    Devuelve las llamadas que pasan los tres filtros y los conteos de cada uno, calculados sin ese mismo filtro."""
    rows, _ = evaluation_rows(session, evaluation)
    records = records_for(session, [r["caseId"] for r in rows], own_version(evaluation))
    open_ = {r["caseId"]: has_uncalibrated(r, records) for r in rows}

    def rejected_by_ai(row: dict) -> set[int]:
        return {c["criterionId"] for c in rejected_chips(row, records)}

    def keep(row: dict, skip: str) -> bool:
        return (
            (skip == "rejected" or rejected is None or rejected in rejected_by_ai(row))
            and (skip == "ai" or ai_verdict is None or row["result"]["verdict"] == ai_verdict)
            and (skip == "reviewer" or reviewer_verdict is None or row["result"]["external"] == reviewer_verdict)
        )

    calls: Counter[int] = Counter()
    pending: Counter[int] = Counter()
    for row in (r for r in rows if keep(r, "rejected")):
        for cid in rejected_by_ai(row):
            calls[cid] += 1
            pending[cid] += open_[row["caseId"]]
    ai = Counter(r["result"]["verdict"] for r in rows if keep(r, "ai"))
    reviewer = Counter(r["result"]["external"] for r in rows if keep(r, "reviewer"))
    facets = {
        "rejectedCounts": [
            {"criterionId": cid, "calls": n, "pending": pending[cid]}
            for cid, n in sorted(calls.items(), key=lambda kv: (-kv[1], kv[0]))
        ],
        "verdictCounts": {
            "ai": {v: ai[v] for v in (PASS, FAIL, "uncertain")},
            "reviewer": {v: reviewer[v] for v in (PASS, FAIL)},
        },
    }
    return {r["caseId"] for r in rows if keep(r, "")}, facets


def sort_items(items: list[dict], sort: str | None, direction: str | None, last: dict[str, str | None]) -> list[dict]:
    """Orden por columna de las bandejas (19, X4 A). Sin `sort` válido, el orden de entrada. Los empates conservan el
    orden de entrada (el de la bandeja). `last`: fecha del último registro por llamada (columna «Revisada el»)."""
    if sort not in SORTS:
        return items

    def key(it: dict) -> Any:
        if sort == "date":
            return it.get("callDate") or ""
        if sort == "reviewed":
            return last.get(it["caseId"]) or ""
        if sort == "ai":
            return VERDICT_RANK.get(it["aiVerdict"], 9)
        if sort == "reviewer":
            return VERDICT_RANK.get(it["reviewerVerdict"], 9)
        if sort == "final":
            return VERDICT_RANK.get(it.get("finalVerdict") or "", 9)
        return it["callId"]

    return sorted(items, key=key, reverse=direction == "desc")


def summarize(segment: str, items: list[dict], records: dict) -> dict[str, Any]:
    counts = {"pending": 0, "confirmed": 0, "ai_wrong": 0, "inconclusive": 0, "none": 0}
    seen_first = 0
    for it in items:
        counts[it["verification"]] += 1
        seen_first += sum(
            1
            for d in it["disagreements"]
            if d["outcome"] is not None and records[(it["caseId"], d["criterionId"])].seen_first
        )
    reviewed = counts["confirmed"] + counts["ai_wrong"] + counts["inconclusive"]
    hits = counts["confirmed"] if segment in ("reviewer", "agree", *AGREE_PARTS) else counts["ai_wrong"]
    return {
        "calls": len(items) - counts["none"],
        "reviewed": reviewed,
        "confirmed": counts["confirmed"],
        "aiWrong": counts["ai_wrong"],
        "inconclusive": counts["inconclusive"],
        "pending": counts["pending"],
        "ci95": wilson(hits, reviewed),
        "seenFirst": seen_first,
        "bothWrong": sum(it.get("bothWrong", 0) for it in items),
    }


def segment_items(rows: list[dict], records: dict, segment: str, criterion: int | None = None) -> list[dict]:
    items = []
    for i, row in enumerate(r for r in rows if matches(r, segment, criterion)):
        found = disagreements(row, records)
        items.append(
            {
                "caseId": row["caseId"],
                "callId": row["callId"],
                "order": i + 1,
                "aiVerdict": row["result"]["verdict"],
                "reviewerVerdict": row["result"]["external"],
                "disagreements": [
                    {"criterionId": d["criterionId"], "kind": d["kind"], "blue": d["blue"], "outcome": d["outcome"]}
                    for d in found
                ],
                "rejectedCriteria": (chips := rejected_chips(row, records)),
                "finalVerdict": final_verdict(chips),
                "verification": call_status([d["outcome"] for d in found], rejected_agreements(row, records)),
                "bothWrong": rejected_agreements(row, records),
                "segment": row["segment"],
                "reasonMatch": row.get("reasonMatch"),
            }
        )
    return items


def summaries(session: Session, evaluation: PromptEvaluation) -> dict[str, Any]:
    """La suma de cada parte, para la línea bajo el mosaico (§6.1)."""
    rows, _ = evaluation_rows(session, evaluation)
    records = records_for(session, [r["caseId"] for r in rows], own_version(evaluation))
    return {s: summarize(s, segment_items(rows, records, s), records) for s in SEGMENTS}


def changed_rows(session: Session, rows: list[dict], vs: str) -> tuple[list[dict], dict[str, str]]:
    """Llamadas que cambian de coincidir a no coincidir (o al revés) frente a la prueba en validación de `vs`
    (10-resumen-mas-informacion.md, B2). Devuelve las filas y, por llamada, «toAgree» o «fromAgree»."""
    other = validation_test(session, vs)
    if other is None:
        raise LookupError("not_tested")
    before = {r["callId"]: r["segment"] == "agree" for r in evaluation_rows(session, other)[0]}
    groups = {}
    for r in rows:
        if r["callId"] in before and before[r["callId"]] != (r["segment"] == "agree"):
            groups[r["caseId"]] = "toAgree" if r["segment"] == "agree" else "fromAgree"
    return [r for r in rows if r["caseId"] in groups], groups


def segment_calls(
    session: Session,
    evaluation: PromptEvaluation,
    segment: str,
    criterion: int | None = None,
    vs: str | None = None,
    sample: int | None = None,
) -> dict[str, Any]:
    rows, _ = evaluation_rows(session, evaluation)
    groups: dict[str, str] = {}
    if segment == "changed":
        if not vs:
            raise LookupError("vs_required")
        rows, groups = changed_rows(session, rows, vs)
        segment_for_items = "all"
    else:
        segment_for_items = segment
    selected = [r for r in rows if segment_for_items == "all" or matches(r, segment_for_items, criterion)]
    if sample:
        # Muestra fija: las primeras `sample` en el orden aleatorio de la lista (mismo orden para todos).
        selected = selected[:sample]
    records = records_for(session, [r["caseId"] for r in selected], own_version(evaluation))
    if segment == "changed" or sample:
        items = segment_items(selected, records, "all", None)
    else:
        items = segment_items(rows, records, segment, criterion)
    for it in items:
        if it["caseId"] in groups:
            it["group"] = groups[it["caseId"]]
    counts = criterion_counts(segment_items(rows, records, "all")) if segment == "all" else None
    from call_audit.api.serializers import typification_out

    cases = {c.id: c for c in session.scalars(select(Case).where(Case.id.in_([i["caseId"] for i in items])))}
    for it in items:
        case = cases.get(it["caseId"])
        it["callDate"] = case.call_date if case else ""
        it["typification"] = typification_out(case) if case else None
        # Evaluador de la planilla («Evaluador» en Revisadas, 21 Z3 A).
        it["evaluator"] = (case.call_metadata or {}).get("external_evaluator") if case else None
    return {
        "version": evaluation.version,
        "evaluationId": evaluation.id,
        "n": len(rows),
        "segment": segment,
        "criterion": criterion,
        "vs": vs,
        "sample": sample,
        "items": items,
        "summary": summarize(segment, items, records),
        **({"criterionCounts": counts} if counts is not None else {}),
    }


def criterion_counts(items: list[dict]) -> list[dict[str, int]]:
    """Por motivo, cuántas llamadas del alcance tienen algo que verificar en él y cuántas de esas siguen pendientes
    (16-lista-verificador-por-motivo, L2 A). Más llamadas primero; en empate, por número de motivo."""
    calls: Counter[int] = Counter()
    pending: Counter[int] = Counter()
    for it in items:
        for cid in {d["criterionId"] for d in it["disagreements"] if d["kind"] in TO_VERIFY}:
            calls[cid] += 1
            pending[cid] += it["verification"] == "pending"
    return [
        {"criterionId": cid, "calls": n, "pending": pending[cid]}
        for cid, n in sorted(calls.items(), key=lambda kv: (-kv[1], kv[0]))
    ]


def analysis_for(patterns: list[DiscrepancyPattern], criterion_id: int, call_id: str) -> dict | None:
    for p in patterns:
        if p.criterion_id != criterion_id or not any(str(c.get("callId")) == call_id for c in p.cases or []):
            continue
        data = p.data or {}
        return {
            "patternId": p.id,
            "title": data.get("title") or "",
            "cause": "observation" if p.is_observation else (data.get("cause") or "unknown"),
            "explanation": data.get("explanation") or "",
        }
    return None


def record_out(
    record: DisagreementVerification, stale: bool, outcome: str | None = None, reviewer: str | None = None
) -> dict[str, Any]:
    """`outcome`: la salida vigente en esta versión (un registro de otra versión se traduce, ver `effective`)."""
    return {
        "outcome": outcome or record.outcome,
        "calibration": calibration_of(record, reviewer) if reviewer is not None else record.correct,
        "correct": record.correct,
        "note": record.note,
        "by": record.decided_by.name if record.decided_by else "",
        "at": record.decided_at.isoformat() if record.decided_at else None,
        "seenFirst": record.seen_first,
        "versionAt": record.version_at,
        "stale": stale,
    }


def case_comparison(
    session: Session, evaluation: PromptEvaluation, segment: str, case_id: str, criterion: int | None = None
) -> dict[str, Any]:
    rows, patterns = evaluation_rows(session, evaluation)
    row = next((r for r in rows if r["caseId"] == case_id), None)
    case = session.get(Case, case_id)
    if row is None or case is None:
        raise LookupError("not_in_test")
    listed = segment in LISTS or criterion is not None
    same = [r for r in rows if matches(r, segment, criterion)] if listed else [row]
    records = records_for(session, [r["caseId"] for r in same] + [case_id], own_version(evaluation))
    ids = [r["caseId"] for r in same]
    index = ids.index(case_id) if case_id in ids else -1
    pending = [r["caseId"] for r in same if has_uncalibrated(r, records)]
    after = [cid for cid in ids[index + 1 :] if cid in pending] if index >= 0 else []
    before = [cid for cid in ids[:index] if cid in pending] if index >= 0 else []
    following = (after or before or [None])[0]
    if following == case_id:
        following = None

    result = row["result"]
    findings = {f["criterionId"]: f for f in result.get("findings") or []}
    rubric = load_rubric(get_settings().rubric_path)
    criteria = []
    for item in row["items"]:
        cid = item["criterionId"]
        finding = findings.get(cid) or {}
        evidence = [e for e in [finding.get("evidence"), *(finding.get("moreEvidence") or [])] if e]
        ai = (
            "uncertain"
            if item["kind"] == "undecided"
            else (FAIL if cid in set(result.get("failCriteria") or []) else PASS)
        )
        record = records.get((case_id, cid))
        reviewer = reviewer_value(result, cid)
        current, stale = effective(record, reviewer, agree=item["kind"] == "agree")
        crit = rubric.criteria.get(cid)
        criteria.append(
            {
                "criterionId": cid,
                "description": crit.description if crit else "",
                "block": crit.block if crit else "",
                "kind": item["kind"],
                "blue": item["blue"],
                "ai": {
                    "verdict": ai,
                    "comment": finding.get("comment") or None,
                    "evidence": evidence,
                    # Motivo 18: motivos de renuncia que sugiere la IA (prompt v2.8+), como en la vista del evaluador.
                    "suggestedReasons": finding.get("suggestedReasons") or [],
                },
                "reviewerFail": reviewer == FAIL,
                "analysis": analysis_for(patterns, cid, row["callId"]) if item["kind"] in TO_VERIFY else None,
                "verification": record_out(record, stale, current, reviewer) if record is not None else None,
            }
        )
    meta = case.call_metadata or {}
    return {
        "caseId": case.id,
        "callId": case.call_id,
        "callDate": case.call_date,
        "durationMs": case.duration_ms,
        "version": evaluation.version,
        "model": evaluation.model,
        "segment": row["segment"],
        "listSegment": segment if segment in LISTS else row["segment"],
        "listCriterion": criterion,
        "aiVerdict": result["verdict"],
        "reviewer": {
            "verdict": result["external"],
            "comment": case.external_comment,
            "evaluator": meta.get("external_evaluator"),
            # «Observacion Calidad» de la planilla (Cambio 23): lo que anotó el evaluador.
            "observation": meta.get("quality_observation"),
        },
        "findingsAvailable": "findings" in result,
        "verification": row_status(row, records),
        "bothWrong": rejected_agreements(row, records),
        "criteria": criteria,
        "position": {
            "index": index + 1 if index >= 0 else None,
            "total": len(same),
            "pending": len(pending),
            "prevCaseId": ids[index - 1] if index > 0 else None,
            "nextCaseId": ids[index + 1] if 0 <= index < len(ids) - 1 else None,
            "nextPendingCaseId": following,
        },
    }


# --- Registro ------------------------------------------------------------------------------------------------------


def record(
    session: Session,
    evaluation: PromptEvaluation,
    actor: User,
    case_id: str,
    criterion_id: int,
    outcome: str | None,
    note: str | None,
    seen_first: bool,
    verdict: str | None = None,
) -> DisagreementVerification:
    """`verdict` (veredicto de calibración, 23): el veredicto correcto del criterio; si viene, el `outcome` se deriva
    (§2: igual al evaluador → `ai_error` / `both_right`; distinto → `reviewer_error` / `both_wrong`)."""
    if verdict is not None and verdict not in (PASS, FAIL):
        raise ValueError("bad_verdict")
    if outcome is None and verdict is None:
        raise ValueError("bad_outcome")
    if verdict is None and outcome not in (*OUTCOMES, *OUTCOMES_AGREE):
        raise ValueError("bad_outcome")
    result = next((r for r in evaluation.results or [] if r["caseId"] == case_id), None)
    if result is None or result.get("externalFails") is None or result.get("error"):
        raise LookupError("not_in_test")
    if criterion_id not in golden_split.layer2_criteria():
        raise LookupError("bad_criterion")
    reviewer = reviewer_value(result, criterion_id)
    ai = (
        "uncertain"
        if criterion_id in set(result.get("uncertainCriteria") or [])
        else (FAIL if criterion_id in set(result.get("failCriteria") or []) else PASS)
    )
    # En un acuerdo solo valen «los dos tienen razón / se equivocaron»; en un desacuerdo, las salidas de siempre.
    agree = ai != "uncertain" and ai == reviewer
    if verdict is not None:
        same = verdict == reviewer
        outcome = ("both_right" if same else "both_wrong") if agree else ("ai_error" if same else "reviewer_error")
    assert outcome is not None
    if (outcome in OUTCOMES_AGREE) != agree:
        raise ValueError("bad_outcome")
    row = session.scalar(
        select(DisagreementVerification).where(
            DisagreementVerification.case_id == case_id, DisagreementVerification.criterion_id == criterion_id
        )
    )
    before = row.outcome if row is not None else None
    if row is None:
        row = DisagreementVerification(case_id=case_id, criterion_id=criterion_id)
        session.add(row)
    row.outcome = outcome
    row.correct = correct_for(outcome, reviewer)
    row.reviewer_fail_at = reviewer == FAIL
    row.ai_verdict_at = ai
    row.version_at = evaluation.version
    row.seen_first = seen_first
    row.note = (note or "").strip() or None
    row.decided_by_id = actor.id
    row.decided_at = now()
    call_id = session.scalar(select(Case.call_id).where(Case.id == case_id)) or case_id
    accounts.log(
        session,
        actor,
        "disagreement_verified",
        f"Llamada {call_id} · motivo {criterion_id}",
        f"{before or 'sin registro'} → {outcome} (v{evaluation.version})",
    )
    session.flush()
    return row


def remove(session: Session, actor: User, case_id: str, criterion_id: int) -> None:
    row = session.scalar(
        select(DisagreementVerification).where(
            DisagreementVerification.case_id == case_id, DisagreementVerification.criterion_id == criterion_id
        )
    )
    if row is None:
        return
    call_id = session.scalar(select(Case.call_id).where(Case.id == case_id)) or case_id
    accounts.log(
        session,
        actor,
        "disagreement_unverified",
        f"Llamada {call_id} · motivo {criterion_id}",
        f"{row.outcome} → borrado",
    )
    session.delete(row)
    session.flush()


# --- Cabecera común en Discrepancias (05-numeros-propuesta.md §4) --------------------------------------------------


def with_summaries(session: Session, evaluation: PromptEvaluation) -> dict[str, Any] | None:
    """El bloque `agreement` de la prueba con la suma de lo verificado a mano en cada parte (§6.1 de 04)."""
    block = agreement.for_evaluation(session, evaluation)
    if block is not None:
        block["verification"] = summaries(session, evaluation)
    return block


def criteria_stats(evaluation: PromptEvaluation, case_ids: set[str] | None) -> dict[str, Any]:
    """Cumple / No cumple según Qubyt por criterio de capa 2 en las llamadas del alcance (22-resumen-tarjetas-y-
    metricas-por-criterio, AA1-AA3). Las llamadas con error no cuentan y los criterios dudosos de Qubyt tampoco: no
    son parte de lo que se muestra."""
    ids = golden_split.layer2_criteria()
    pass_ = Counter[int]()
    fail = Counter[int]()
    calls = 0
    for result in evaluation.results or []:
        if result.get("error") or (case_ids is not None and result["caseId"] not in case_ids):
            continue
        calls += 1
        fails = {int(x) for x in result.get("failCriteria") or []}
        uncertain = {int(x) for x in result.get("uncertainCriteria") or []}
        for cid in ids:
            if cid in uncertain:
                continue
            (fail if cid in fails else pass_)[cid] += 1
    by = [
        {"criterionId": cid, "evaluated": pass_[cid] + fail[cid], "pass": pass_[cid], "fail": fail[cid]} for cid in ids
    ]
    total_pass, total_fail = sum(pass_.values()), sum(fail.values())
    return {
        "calls": calls,
        "evaluated": total_pass + total_fail,
        "pass": total_pass,
        "fail": total_fail,
        "byCriterion": by,
    }


def latest_quality(session: Session) -> dict[str, Any] | None:
    """La última prueba de versión terminada sobre validación, para la cabecera de Discrepancias › Resumen: las mismas
    cifras que su pestaña Prueba. None si no hay ninguna."""
    from call_audit import prompt_evaluation

    split = prompt_evaluation.eval_split(session)
    tests = session.scalars(
        select(PromptEvaluation)
        .where(PromptEvaluation.status == "done")
        .order_by(PromptEvaluation.finished_at.desc().nulls_last(), PromptEvaluation.created_at.desc())
    )
    for ev in tests:
        # Sin sets asignados (golden_split.default_split devuelve None) vale cualquier prueba.
        if not prompt_evaluation.is_test(ev) or (split is not None and ev.split != split):
            continue
        out = quality_out(session, ev)
        if out is not None:
            return out
    return None


def same_call_rules(session: Session, version: str) -> int:
    """Reglas incluidas en `version` que salen de un análisis de causa, es decir, de las mismas llamadas de validación
    con que se mide (aviso N8 A, 06-ajustes-feedback.md §4.2)."""
    from call_audit.persistence.models import DiscrepancyAnalysis, DiscrepancyPattern, ProposalDecision

    return len(
        session.scalars(
            select(ProposalDecision.pattern_id)
            .join(DiscrepancyPattern, DiscrepancyPattern.id == ProposalDecision.pattern_id)
            .join(DiscrepancyAnalysis, DiscrepancyAnalysis.id == DiscrepancyPattern.analysis_id)
            .where(ProposalDecision.included_in_version == version, DiscrepancyAnalysis.purpose == "attribution")
        ).all()
    )


def quality_out(session: Session, ev: PromptEvaluation) -> dict[str, Any] | None:
    from call_audit import prompt_evaluation

    block = with_summaries(session, ev)
    if block is None:
        return None
    block["sameCallRules"] = same_call_rules(session, ev.version)
    latest = prompt_evaluation.latest(session, ev.version)
    return {
        "version": ev.version,
        "evaluationId": ev.id,
        "model": ev.model,
        "finishedAt": ev.finished_at.isoformat() if ev.finished_at else None,
        "listVersion": ev.version if latest is not None and latest.id == ev.id else None,
        "isCurrent": False,
        "agreement": block,
    }


def validation_test(session: Session, version: str) -> PromptEvaluation | None:
    """La última prueba terminada de `version` sobre validación."""
    from call_audit import prompt_evaluation

    split = prompt_evaluation.eval_split(session)
    for ev in session.scalars(
        select(PromptEvaluation)
        .where(PromptEvaluation.version == version, PromptEvaluation.status == "done")
        .order_by(PromptEvaluation.created_at.desc())
    ):
        if prompt_evaluation.is_test(ev) and (split is None or ev.split == split):
            return ev
    return None


def quality_for_analysis(session: Session, run: Any) -> dict[str, Any] | None:
    """Qué prueba muestra el Resumen de Discrepancias según el análisis elegido (06-ajustes-feedback.md §4.1):
    - análisis de causa: su prueba de validación;
    - del loop (prueba en entrenamiento): la prueba de validación de esa versión, o `missing` si no hay;
    - antiguo, sobre la vigente: la vigente medida en validación, sin azul;
    - sin análisis: la última prueba sobre validación."""
    from call_audit import prompt_evaluation
    from call_audit.persistence.models import PromptVersion

    if run is None:
        return latest_quality(session)
    source = session.get(PromptEvaluation, run.source_evaluation_id) if run.source_evaluation_id else None
    if source is not None:
        split = prompt_evaluation.eval_split(session)
        ev = source if (split is None or source.split == split) else validation_test(session, source.version)
        if ev is None:
            return {"version": source.version, "missing": True}
        return quality_out(session, ev)
    current = prompt_evaluation.current_metrics(session)
    active = session.scalar(select(PromptVersion).where(PromptVersion.status == "active"))
    if not current or not current.get("agreement") or active is None:
        return None
    return {
        "version": active.version,
        "model": active.model,
        "finishedAt": None,
        "listVersion": None,
        "isCurrent": True,
        "agreement": current["agreement"],
    }
