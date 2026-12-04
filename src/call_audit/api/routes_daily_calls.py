"""Llamadas diarias y evaluación del Supervisor 2 (docs/ux/llamadas-diarias)."""

from datetime import UTC, date, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from call_audit import accounts, companies, daily_calls, daily_report
from call_audit.api.deps import CurrentUser, DbSession, require_company
from call_audit.api.routes_evaluator import ReviewIn, RubricDep, alert_critical
from call_audit.persistence.models import Alert, Case, Review, SupervisorReview, User

router = APIRouter(prefix="/api")


def supervisor_2(user: CurrentUser) -> User:
    if user.role != daily_report.SUPERVISOR:
        raise HTTPException(403, "Solo para supervisores")
    return require_company(user)


Supervisor2 = Annotated[User, Depends(supervisor_2)]
Page = Annotated[int, Query(ge=1)]


@router.get("/daily-calls")
def list_days(session: DbSession, user: Supervisor2, rubric: RubricDep, page: Page = 1):
    return daily_calls.days(session, user.company_id, rubric, page)


@router.get("/daily-calls/{day}")
def list_calls(
    day: date,
    session: DbSession,
    user: Supervisor2,
    rubric: RubricDep,
    call: str | None = None,
    type: str | None = None,  # noqa: A002
    verdict: Literal["compliant", "non_compliant", "none"] | None = None,
    criterion: int | None = None,
    evaluation: Literal["evaluated", "not_evaluated", "modified"] | None = None,
    sort: Literal["call", "type", "verdict", "rejected"] = "call",
    dir: Literal["asc", "desc"] = "asc",  # noqa: A002
    page: Page = 1,
):
    filters = {"call": call, "type": type, "verdict": verdict, "criterion": criterion, "evaluation": evaluation}
    return daily_calls.day_calls(session, user.company_id, day.isoformat(), rubric, filters, sort, dir == "desc", page)


class SupervisorReviewIn(ReviewIn):
    # Última decisión que el supervisor tenía a la vista: si hay otra más nueva, no la pisa.
    seenDecisionAt: datetime | None = None  # noqa: N815


@router.post("/cases/{case_id}/supervisor-review", status_code=204)
def save_review(case_id: str, body: SupervisorReviewIn, session: DbSession, user: Supervisor2, rubric: RubricDep):
    case = session.get(Case, case_id, with_for_update=True)
    if case is None or not companies.can_see(user, case):
        raise HTTPException(404, "Caso no encontrado")
    if {i.criterionId for i in body.items} != set(rubric.criteria):
        raise HTTPException(422, "La evaluación debe traer todos los criterios")
    before = daily_report.case_result(session, case, rubric)
    seen = accounts.aware(body.seenDecisionAt) if body.seenDecisionAt else None
    if before.decided_at != seen:
        raise HTTPException(409, {"code": "newer_decision", "errors": [before.evaluator]})

    review = session.scalar(select(SupervisorReview).where(SupervisorReview.case_id == case.id))
    if review is None:
        review = SupervisorReview(case_id=case.id)
        session.add(review)
    review.user = user
    review.items = [i.model_dump(exclude_none=True) for i in body.items]
    review.bad_transcript_turns = body.badTranscriptTurns
    review.review_seconds = body.reviewSeconds
    review.submitted_at = datetime.now(UTC)
    try:
        session.flush()
    except IntegrityError as exc:  # otro supervisor guardó la primera evaluación al mismo tiempo
        session.rollback()
        raise HTTPException(409, {"code": "newer_decision", "errors": []}) from exc

    after = daily_report.case_result(session, case, rubric)
    has_evaluator = session.scalar(select(Review.id).where(Review.case_id == case.id)) is not None
    case.status = "overridden" if has_evaluator and after.modified else "closed"
    case.locked_by_id = None
    alerted = set(
        session.scalars(select(Alert.criterion_id).where(Alert.case_id == case.id, Alert.kind == "critical_confirmed"))
    )
    alert_critical(session, case, [i for i in body.items if i.criterionId not in alerted], user, rubric)
    accounts.log(session, user, "call_evaluated", case.call_id)
    session.commit()
