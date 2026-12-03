"""Reportes diarios para la empresa. Solo el admin Qubico los ve y los genera: así no sale nada sin validar."""

import re
from datetime import date

from fastapi import APIRouter, HTTPException, Response
from sqlalchemy.exc import IntegrityError

from call_audit import accounts, daily_report
from call_audit.api.deps import Admin, DbSession
from call_audit.api.routes_evaluator import RubricDep
from call_audit.persistence.models import Company, DailyReport

router = APIRouter(prefix="/api/admin")


def get_company(session: DbSession, company_id: str) -> Company:
    company = session.get(Company, company_id)
    if company is None:
        raise HTTPException(404, "not_found")
    return company


def report_out(report: DailyReport) -> dict:
    return {
        "id": report.id,
        "version": report.version,
        "callCount": report.call_count,
        "createdAt": accounts.aware(report.created_at).isoformat(),
        "createdBy": report.created_by.name,
    }


def filename(report: DailyReport) -> str:
    company = re.sub(r"[^A-Za-z0-9]+", "-", report.company.name).strip("-") or "empresa"
    return f"{company}_{report.call_date}_v{report.version:02d}.csv"


@router.get("/companies/{company_id}/daily-reports")
def list_days(company_id: str, session: DbSession, _: Admin, rubric: RubricDep):
    get_company(session, company_id)
    return daily_report.days(session, company_id, rubric)


@router.get("/companies/{company_id}/daily-reports/{day}")
def day_preview(company_id: str, day: date, session: DbSession, _: Admin, rubric: RubricDep):
    get_company(session, company_id)
    data = daily_report.preview(session, company_id, day.isoformat(), rubric)
    return data | {"date": day.isoformat(), "versions": [report_out(r) for r in data["versions"]]}


@router.post("/companies/{company_id}/daily-reports/{day}", status_code=201)
def generate(company_id: str, day: date, session: DbSession, user: Admin, rubric: RubricDep):
    company = get_company(session, company_id)
    try:
        report = daily_report.generate(session, company, day.isoformat(), rubric, user)
    except ValueError as exc:
        raise HTTPException(409, str(exc)) from exc
    except IntegrityError as exc:
        # Otra persona generó la misma versión al mismo tiempo.
        session.rollback()
        raise HTTPException(409, "version_conflict") from exc
    accounts.log(session, user, "report_generated", filename(report), f"{report.call_count} llamadas")
    session.commit()
    return report_out(report)


@router.get("/daily-reports/{report_id}/file")
def download(report_id: str, session: DbSession, user: Admin) -> Response:
    report = session.get(DailyReport, report_id)
    if report is None:
        raise HTTPException(404, "not_found")
    accounts.log(session, user, "report_downloaded", filename(report))
    session.commit()
    return Response(
        report.content.encode("utf-8-sig"),  # con BOM: Excel muestra bien las tildes
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename(report)}"'},
    )
