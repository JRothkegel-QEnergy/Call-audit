"""Empresas: qué casos (audios) ve cada usuario.

El admin Qubico ve todo. Cualquier otro rol ve solo los casos de su empresa; sin empresa, no ve ninguno.
"""

from sqlalchemy import ColumnElement, false, select, true
from sqlalchemy.orm import Session

from call_audit.persistence.models import Case, Company, User

OPEN_STATUSES = ("pending", "in_review", "reopened")

ADMIN = "qubico_admin"


def sees_all(user: User) -> bool:
    return user.role == ADMIN


def case_filter(user: User) -> ColumnElement[bool]:
    """Condición para `select(Case).where(...)` con los casos que el usuario puede ver."""
    if sees_all(user):
        return true()
    if user.company_id is None:
        return false()
    return Case.company_id == user.company_id


def can_see(user: User, case: Case) -> bool:
    return sees_all(user) or (user.company_id is not None and case.company_id == user.company_id)


def visible_case_ids(session: Session, user: User) -> set[str] | None:
    """Ids de los casos visibles; None si ve todos (admin)."""
    if sees_all(user):
        return None
    return set(session.scalars(select(Case.id).where(case_filter(user))))


def by_name(session: Session, name: str) -> Company | None:
    return session.scalar(select(Company).where(Company.name == name.strip()))


def create(session: Session, name: str) -> Company:
    clean = name.strip()
    if not clean:
        raise ValueError("invalid")
    if by_name(session, clean) is not None:
        raise ValueError("duplicate_name")
    company = Company(name=clean)
    session.add(company)
    session.flush()
    return company


def get_or_create(session: Session, name: str) -> Company:
    return by_name(session, name) or create(session, name)


def release_other_companies(session: Session, user: User) -> int:
    """Al cambiar la empresa de una persona: las llamadas abiertas que tenía tomadas o asignadas y que ya no ve vuelven
    a la cola (sin dueño). Si es verificador, sus llamadas pendientes de verificar vuelven a «Sin asignar»."""
    from call_audit import assignments

    released = 0
    held = select(Case).where(
        Case.status.in_(OPEN_STATUSES),
        (Case.locked_by_id == user.id) | (Case.assigned_evaluator_id == user.id),
    )
    for case in session.scalars(held):
        if can_see(user, case):
            continue
        if case.locked_by_id == user.id:
            case.locked_by_id = None
            if case.status == "in_review":
                case.status = "pending"
        if case.assigned_evaluator_id == user.id:
            case.assigned_evaluator_id = None
        released += 1
    if user.role == assignments.VERIFIER:
        released += assignments.release_pending(session, user.id)
    session.flush()
    return released
