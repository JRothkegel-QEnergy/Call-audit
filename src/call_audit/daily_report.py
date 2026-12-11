"""Reporte de un día de llamadas para la empresa, en Excel y con versiones (reunión 2026-12-03).

Sin IA. Parte de lo que evaluó Qubyt y le aplica las decisiones humanas: la revisión del evaluador y la calibración por
criterio. Se puede generar con el día sin revisar, a medias o completo. El formato (columnas y valores) es la propuesta
de Qubico; falta confirmarlo con la empresa (docs/client-open-questions.md, 31).
"""

import csv
import io
import re
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import datetime
from zoneinfo import ZoneInfo

from openpyxl import Workbook
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE
from openpyxl.styles import Font
from openpyxl.utils import get_column_letter
from sqlalchemy import func, select
from sqlalchemy.orm import Session, defer, load_only

from call_audit.accounts import aware
from call_audit.persistence.models import (
    Case,
    Company,
    DailyReport,
    DisagreementVerification,
    ModelRun,
    Review,
    SupervisorReview,
    User,
    VerificationAssignment,
)
from call_audit.rubric import Rubric

CHILE = ZoneInfo("America/Santiago")
QUBYT = "Qubyt"
SUPERVISOR = "qubico_verifier"  # rol «Supervisor 2»


@dataclass
class CallResult:
    call_id: str
    recording: str
    verdict: str | None  # None: Qubyt no pudo evaluarla y nadie la revisó
    evaluator: str
    evaluated_at: datetime | None
    reviewed: bool
    criteria: dict[int, str] = field(default_factory=dict)
    comments: dict[int, str] = field(default_factory=dict)
    minutes: dict[int, str] = field(default_factory=dict)  # dónde escuchar cada criterio (mm:ss)
    qubyt: dict[int, str] = field(default_factory=dict)  # resultado antes de las decisiones humanas
    history: dict[int, list[dict]] = field(default_factory=dict)  # quién cambió el criterio, en orden
    decided_at: datetime | None = None  # última decisión humana
    modified: bool = False  # el supervisor cambió algún criterio

    @property
    def rejected(self) -> list[int]:
        return sorted(cid for cid, v in self.criteria.items() if v == "non_compliant")


def rejected_criteria(run: ModelRun) -> set[int]:
    """Los que Qubyt marcó «no cumple», aunque la app los haya dejado dudosos porque la cita no era idéntica."""
    if run.verdict != "non_compliant":
        return set()
    return {int(n) for n in re.findall(r"\d+", run.applied_rule or "")}


def cut_transcript(run: ModelRun) -> bool:
    """Se transcribió solo el inicio de la llamada: no hay cómo decir que cumple."""
    return run.verdict == "uncertain" and any(
        f["verdict"] == "uncertain" and (f.get("comment") or "").lower().startswith("transcripción cortada")
        for f in run.findings
    )


def settled(verdict: str | None) -> str | None:
    """Lo dudoso cumple: no hay una falta probada."""
    return "compliant" if verdict in ("uncertain", "not_applicable") else verdict


def resolve(
    case: Case,
    run: ModelRun | None,
    review: Review | None,
    verifications: list[DisagreementVerification],
    assignment: VerificationAssignment | None,
    rubric: Rubric,
    supervisor_review: SupervisorReview | None = None,
) -> CallResult:
    """Estado final de la llamada, y si el supervisor cambió algún criterio respecto de lo que habría sin él."""
    result = combine(case, run, review, verifications, assignment, rubric, supervisor_review)
    others = [v for v in verifications if v.decided_by.role != SUPERVISOR]
    if supervisor_review is not None or len(others) < len(verifications):
        before = combine(case, run, review, others, assignment, rubric, None)
        result.modified = before.verdict is not None and before.rejected != result.rejected
    return result


def combine(
    case: Case,
    run: ModelRun | None,
    review: Review | None,
    verifications: list[DisagreementVerification],
    assignment: VerificationAssignment | None,
    rubric: Rubric,
    supervisor_review: SupervisorReview | None,
) -> CallResult:
    """Estado final de la llamada, solo cumple o no cumple (Johannes, 2026-12-03): lo que Qubyt o una persona dejó
    dudoso cumple, porque no hay una falta probada. Entre decisiones humanas sobre un criterio manda la más reciente."""
    evaluated = run is not None and run.error is None and not cut_transcript(run)
    criteria: dict[int, str] = {}
    comments: dict[int, str] = {}
    minutes: dict[int, str] = {}
    if evaluated:
        # Un criterio sin hallazgo es «Cumple», igual que en el detalle de la llamada.
        criteria = dict.fromkeys(rubric.criteria, "compliant")
        for f in run.findings:
            criteria[f["criterionId"]] = f["verdict"]
            comments[f["criterionId"]] = f.get("comment") or ""
            start = (f.get("evidence") or {}).get("startMs")
            if start is not None:
                minutes[f["criterionId"]] = f"{start // 60000:02d}:{start // 1000 % 60:02d}"
        criteria |= dict.fromkeys(rejected_criteria(run) & criteria.keys(), "non_compliant")

    qubyt = dict(criteria)
    people: list[tuple[datetime, User]] = []
    decisions: list[tuple[datetime, int, str, str, User, int | None]] = []
    history: dict[int, list[dict]] = defaultdict(list)

    def track(cid: int, verdict: str, user: User, comment: str = "", at_ms: int | None = None) -> None:
        if settled(criteria.get(cid, "compliant")) != settled(verdict):
            entry = {"role": user.role, "verdict": settled(verdict), "comment": comment, "atMs": at_ms}
            history[cid].append(entry)

    if review is not None:
        at = aware(review.submitted_at)
        people.append((at, review.evaluator))
        for item in review.items:
            if item["action"] == "accepted_unchanged":
                if item["verdict"] != "uncertain":  # aceptó lo que había: vale lo que dijo Qubyt
                    track(item["criterionId"], item["verdict"], review.evaluator)
                    criteria[item["criterionId"]] = item["verdict"]
            else:
                decisions.append(decision(at, item, review.evaluator))
    if supervisor_review is not None:
        at = aware(supervisor_review.submitted_at)
        people.append((at, supervisor_review.user))
        # También lo que dejó igual: vale lo que vio en pantalla, aunque después cambie el resultado de Qubyt.
        decisions += [decision(at, item, supervisor_review.user) for item in supervisor_review.items]
    for v in verifications:
        people.append((aware(v.decided_at), v.decided_by))
        if v.correct:
            # Sin la nota: es interna de la calibración y el reporte va a la empresa.
            decisions.append((aware(v.decided_at), v.criterion_id, v.correct, "", v.decided_by, None))
    if assignment is not None and assignment.reviewed_at and assignment.reviewed_by:
        people.append((aware(assignment.reviewed_at), assignment.reviewed_by))
    for _, criterion_id, verdict, comment, user, at_ms in sorted(decisions, key=lambda d: d[0]):
        track(criterion_id, verdict, user, comment, at_ms)
        if comment or criteria.get(criterion_id) != verdict:
            comments[criterion_id] = comment
        criteria[criterion_id] = verdict

    criteria = {cid: "compliant" if v == "uncertain" else v for cid, v in criteria.items()}
    if review is None and supervisor_review is None and not evaluated:
        verdict = None  # calibrar un criterio suelto no alcanza para aprobar una llamada sin evaluar
    else:
        verdict = "non_compliant" if "non_compliant" in criteria.values() else "compliant"
    last = max(people, key=lambda p: p[0], default=None)
    return CallResult(
        call_id=case.call_id,
        recording=case.recording,
        verdict=verdict,
        evaluator=last[1].name if last else QUBYT if evaluated else "",
        evaluated_at=last[0] if last else aware(run.run_at) if evaluated else None,
        # Calibrar un criterio suelto no cuenta como llamada revisada.
        reviewed=review is not None or supervisor_review is not None or bool(assignment and assignment.reviewed_at),
        criteria=criteria,
        comments=comments,
        minutes=minutes,
        qubyt=qubyt,
        history=dict(history),
        decided_at=last[0] if last else None,
    )


def decision(at: datetime, item: dict, user: User) -> tuple[datetime, int, str, str, User, int | None]:
    return at, item["criterionId"], item["verdict"], item.get("comment") or "", user, item.get("atMs")


def day_results(session: Session, company_id: str, day: str, rubric: Rubric) -> list[CallResult]:
    in_day = (Case.company_id == company_id, Case.call_date == day)
    ids = select(Case.id).where(*in_day)
    # Sin la transcripción ni la respuesta cruda: un día puede traer miles de llamadas.
    cases = session.scalars(
        select(Case).where(*in_day).order_by(Case.call_id).options(load_only(Case.call_id, Case.recording))
    ).all()
    runs: dict[str, ModelRun] = {}
    columns = (ModelRun.case_id, ModelRun.is_current, ModelRun.verdict, ModelRun.findings, ModelRun.run_at)
    for run in session.scalars(
        select(ModelRun)
        .where(ModelRun.case_id.in_(ids))
        .order_by(ModelRun.run_at)
        .options(load_only(*columns, ModelRun.error, ModelRun.applied_rule))
    ):
        if run.is_current or run.case_id not in runs:
            runs[run.case_id] = run
    reviews = {r.case_id: r for r in session.scalars(select(Review).where(Review.case_id.in_(ids)))}
    supervised = {
        r.case_id: r for r in session.scalars(select(SupervisorReview).where(SupervisorReview.case_id.in_(ids)))
    }
    assigned = {
        a.case_id: a
        for a in session.scalars(select(VerificationAssignment).where(VerificationAssignment.case_id.in_(ids)))
    }
    verified: dict[str, list[DisagreementVerification]] = defaultdict(list)
    for v in session.scalars(select(DisagreementVerification).where(DisagreementVerification.case_id.in_(ids))):
        verified[v.case_id].append(v)
    return [
        resolve(c, runs.get(c.id), reviews.get(c.id), verified[c.id], assigned.get(c.id), rubric, supervised.get(c.id))
        for c in cases
    ]


def case_result(session: Session, case: Case, rubric: Rubric) -> CallResult:
    """El resultado de una sola llamada, con la misma regla del día."""
    run = next((r for r in case.runs if r.is_current), case.runs[0] if case.runs else None)
    return resolve(
        case,
        run,
        session.scalar(select(Review).where(Review.case_id == case.id)),
        list(session.scalars(select(DisagreementVerification).where(DisagreementVerification.case_id == case.id))),
        session.scalar(select(VerificationAssignment).where(VerificationAssignment.case_id == case.id)),
        rubric,
        session.scalar(select(SupervisorReview).where(SupervisorReview.case_id == case.id)),
    )


def one_line(text: str) -> str:
    return " ".join(ILLEGAL_CHARACTERS_RE.sub("", text).split())


def note(result: CallResult, cid: int) -> str:
    """«Comentario (min 02:15).», escrito como lo dejaría una persona (Johannes, 2026-12-11): sin el código del
    criterio, que ya está en su columna, y sin «sin minuto». Sin comentario no hay nada que decir."""
    comment = one_line(result.comments.get(cid, "")).rstrip(" .;,")
    if not comment:
        return ""
    minute = result.minutes.get(cid)
    if minute and minute not in comment:
        comment += f" (min {minute})"
    end = "" if comment[-1] in "?!" else "."
    return comment[0].upper() + comment[1:] + end


def observations(result: CallResult, order: list[int]) -> str:
    """Las notas de los criterios que no cumplen, como un párrafo corrido y sin repetir la misma frase."""
    notes = [note(result, cid) for cid in order if result.criteria.get(cid) == "non_compliant"]
    return " ".join(dict.fromkeys(n for n in notes if n))


def to_csv(results: list[CallResult], rubric: Rubric) -> str:
    """Contenido que se guarda y se compara entre versiones; `to_xlsx` lo pasa a Excel. Solo APROBADA o RECHAZADA y
    CUMPLE o NO CUMPLE (Johannes, 2026-12-03): lo que no aplica cumple, y una llamada sin evaluar no va."""
    order = sorted(rubric.criteria)
    buffer = io.StringIO()
    writer = csv.writer(buffer, delimiter=";", lineterminator="\r\n")
    writer.writerow(
        ["ID_LLAMADA", "GRABACION", "FECHA_EVALUACION", "ESTADO_CALIDAD", "EVALUADOR"]
        + [f"C{cid:02d}" for cid in order]
        + ["OBSERVACIONES"]
    )
    for r in results:
        if r.verdict is None:
            continue
        writer.writerow(
            [
                one_line(r.call_id),
                one_line(r.recording),
                r.evaluated_at.astimezone(CHILE).date().isoformat() if r.evaluated_at else "",
                "RECHAZADA" if r.verdict == "non_compliant" else "APROBADA",
                one_line(r.evaluator),
            ]
            + ["NO CUMPLE" if r.criteria.get(cid) == "non_compliant" else "CUMPLE" for cid in order]
            + [observations(r, order)]
        )
    return buffer.getvalue()


def to_xlsx(report: DailyReport) -> bytes:
    book = Workbook()
    sheet = book.active
    sheet.title = report.call_date
    for y, row in enumerate(csv.reader(io.StringIO(report.content), delimiter=";"), start=1):
        for x, value in enumerate(row, start=1):
            cell = sheet.cell(y, x, value)
            if value:
                cell.data_type = "s"  # siempre texto: un comentario que parte con «=» no es una fórmula
            if y == 1:
                cell.font = Font(bold=True)
                sheet.column_dimensions[get_column_letter(x)].width = 11 if re.fullmatch(r"C\d\d", value) else 24
    sheet.column_dimensions[get_column_letter(sheet.max_column)].width = 100
    sheet.freeze_panes = "B2"
    sheet.auto_filter.ref = sheet.dimensions
    buffer = io.BytesIO()
    book.save(buffer)
    return buffer.getvalue()


def filename(report: DailyReport) -> str:
    return f"report_{report.call_date}_v{report.version}.xlsx"


def can_upload(report: DailyReport, latest: DailyReport, sftp_company: str) -> bool:
    """Solo la última versión, una vez y a la empresa dueña del SFTP. Los reportes anteriores al Excel (sin minutos y
    con los criterios en otro orden) no se suben: se genera otra versión."""
    current_format = ";C01;C02;" in report.content.partition("\n")[0]
    return report.id == latest.id and not report.uploaded_at and report.company.name == sftp_company and current_format


def versions(session: Session, company_id: str, day: str) -> list[DailyReport]:
    """De la más nueva a la más antigua."""
    return list(
        session.scalars(
            select(DailyReport)
            .where(DailyReport.company_id == company_id, DailyReport.call_date == day)
            .order_by(DailyReport.version.desc())
        )
    )


def days(session: Session, company_id: str, rubric: Rubric) -> list[dict]:
    """Días con llamadas, del más reciente al más antiguo, con su última versión y si cambió desde que se emitió."""
    counts = session.execute(
        select(Case.call_date, func.count())
        .where(Case.company_id == company_id)
        .group_by(Case.call_date)
        .order_by(Case.call_date.desc())
    ).all()
    latest = {
        r.call_date: r
        for r in session.scalars(
            select(DailyReport)
            .where(DailyReport.company_id == company_id)
            .order_by(DailyReport.version)
            .options(defer(DailyReport.content))
        )
    }
    touched = touched_days(session, company_id, {day: calls for day, calls in counts}, latest)
    return [
        {
            "date": day,
            "calls": calls,
            "latestVersion": latest[day].version if day in latest else None,
            # Solo los días con movimiento se recalculan: rehacer todos en cada carga sería lento.
            "hasChanges": day in touched
            and latest[day].content != to_csv(day_results(session, company_id, day, rubric), rubric),
        }
        for day, calls in counts
    ]


def touched_days(session: Session, company_id: str, calls: dict[str, int], latest: dict[str, DailyReport]) -> set[str]:
    """Días con reporte donde hubo llamadas, evaluaciones o decisiones nuevas (o borradas) después de emitirlo."""

    def by_day(value, model) -> dict:
        query = select(Case.call_date, value).join(model, model.case_id == Case.id)
        rows = session.execute(query.where(Case.company_id == company_id).group_by(Case.call_date))
        return {day: found for day, found in rows}

    activity = [
        by_day(func.max(ModelRun.run_at), ModelRun),
        by_day(func.max(Review.submitted_at), Review),
        by_day(func.max(SupervisorReview.submitted_at), SupervisorReview),
        by_day(func.max(DisagreementVerification.decided_at), DisagreementVerification),
        by_day(func.max(VerificationAssignment.reviewed_at), VerificationAssignment),
    ]
    verified = by_day(func.count(), DisagreementVerification)
    return {
        day
        for day, report in latest.items()
        if calls.get(day, 0) != report.call_count
        or verified.get(day, 0) != report.verification_count
        or any(a.get(day) and aware(a[day]) > aware(report.created_at) for a in activity)
    }


def criteria_rejections(results: list[CallResult], rubric: Rubric) -> list[dict]:
    """Por criterio, cuántas llamadas evaluadas lo incumplen y en cuántas es el único incumplido (§3.2 de
    docs/ux/reporte-diario/07-especificacion.md). Las sin evaluar no cuentan, igual que en el Excel."""
    rejected: Counter[int] = Counter()
    only: Counter[int] = Counter()
    for r in results:
        if r.verdict is None:
            continue
        failed = r.rejected
        rejected.update(failed)
        if len(failed) == 1:
            only[failed[0]] += 1
    return [
        {"criterionId": cid, "description": c.description, "rejected": rejected[cid], "only": only[cid]}
        for cid, c in sorted(rubric.criteria.items())
    ]


def preview(session: Session, company_id: str, day: str, rubric: Rubric) -> dict:
    """Qué saldría si se genera ahora: se revisa antes de emitir."""
    results = day_results(session, company_id, day, rubric)
    issued = versions(session, company_id, day)
    count = Counter(r.verdict for r in results)
    return {
        "calls": len(results),
        "reviewed": sum(r.reviewed for r in results),
        "approved": count["compliant"],
        "rejected": count["non_compliant"],
        "notEvaluated": count[None],
        "criteria": criteria_rejections(results, rubric),
        "hasChanges": any(r.verdict for r in results) and (not issued or issued[0].content != to_csv(results, rubric)),
        "versions": issued,
    }


def generate(session: Session, company: Company, day: str, rubric: Rubric, user: User) -> DailyReport:
    """Emite la siguiente versión del día. ValueError: `no_calls` o `no_changes` (nada cambió desde la última)."""
    results = day_results(session, company.id, day, rubric)
    if not any(r.verdict for r in results):  # sin llamadas evaluadas el Excel saldría vacío
        raise ValueError("no_calls")
    content = to_csv(results, rubric)
    issued = versions(session, company.id, day)
    if issued and issued[0].content == content:
        raise ValueError("no_changes")
    report = DailyReport(
        company=company,
        call_date=day,
        version=issued[0].version + 1 if issued else 1,
        call_count=len(results),
        verification_count=session.scalar(
            select(func.count())
            .select_from(DisagreementVerification)
            .join(Case, DisagreementVerification.case_id == Case.id)
            .where(Case.company_id == company.id, Case.call_date == day)
        ),
        content=content,
        created_by=user,
    )
    session.add(report)
    session.flush()
    return report
