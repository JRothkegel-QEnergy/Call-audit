"""Reportes diarios para la empresa. Solo el admin Qubico los ve y los genera: así no sale nada sin validar."""

import logging
from datetime import UTC, date, datetime

from fastapi import APIRouter, HTTPException, Response
from sqlalchemy.exc import IntegrityError

from call_audit import accounts, daily_report
from call_audit.api.deps import Admin, DbSession
from call_audit.api.routes_evaluator import RubricDep
from call_audit.config import get_settings
from call_audit.daily_report import can_upload, filename
from call_audit.ingestion.sftp_store import upload_report
from call_audit.persistence.models import Company, DailyReport

router = APIRouter(prefix="/api/admin")
logger = logging.getLogger(__name__)


def get_company(session: DbSession, company_id: str) -> Company:
    company = session.get(Company, company_id)
    if company is None:
        raise HTTPException(404, "not_found")
    return company


def report_out(report: DailyReport, latest: DailyReport) -> dict:
    return {
        "id": report.id,
        "version": report.version,
        "callCount": len(report.content.splitlines()) - 1,  # las que van en el Excel, sin el encabezado
        "createdAt": accounts.aware(report.created_at).isoformat(),
        "createdBy": report.created_by.name,
        "fileName": filename(report),
        "canUpload": can_upload(report, latest, get_settings().sftp_company),
        "uploadedAt": accounts.aware(report.uploaded_at).isoformat() if report.uploaded_at else None,
        "uploadedBy": report.uploaded_by.name if report.uploaded_by else None,
    }


def detail(report: DailyReport) -> str:
    return f"{report.company.name} · llamadas del {report.call_date} · versión {report.version:02d}"


@router.get("/companies/{company_id}/daily-reports")
def list_days(company_id: str, session: DbSession, _: Admin, rubric: RubricDep):
    get_company(session, company_id)
    return daily_report.days(session, company_id, rubric)


@router.get("/companies/{company_id}/daily-reports/{day}")
def day_preview(company_id: str, day: date, session: DbSession, _: Admin, rubric: RubricDep):
    get_company(session, company_id)
    data = daily_report.preview(session, company_id, day.isoformat(), rubric)
    return data | {"date": day.isoformat(), "versions": [report_out(r, data["versions"][0]) for r in data["versions"]]}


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
    accounts.log(session, user, "report_generated", filename(report), detail(report))
    session.commit()
    return report_out(report, report)


@router.get("/daily-reports/{report_id}/file")
def download(report_id: str, session: DbSession, user: Admin) -> Response:
    report = session.get(DailyReport, report_id)
    if report is None:
        raise HTTPException(404, "not_found")
    accounts.log(session, user, "report_downloaded", filename(report), detail(report))
    session.commit()
    return Response(
        daily_report.to_xlsx(report),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename(report)}"'},
    )


@router.post("/daily-reports/{report_id}/upload")
def upload(report_id: str, session: DbSession, user: Admin):
    """Sube el Excel al SFTP de la empresa, que lo ve de inmediato."""
    report = session.get(DailyReport, report_id)
    if report is None:
        raise HTTPException(404, "not_found")
    settings = get_settings()
    latest = daily_report.versions(session, report.company_id, report.call_date)[0]
    if not can_upload(report, latest, settings.sftp_company):
        raise HTTPException(409, "cannot_upload")
    try:
        upload_report(settings, filename(report), daily_report.to_xlsx(report))
    except Exception as exc:  # red, credenciales, permisos o llave del servidor: para la persona es lo mismo
        logger.exception("No se pudo subir el reporte %s al SFTP", report.id)
        raise HTTPException(502, "upload_failed") from exc
    report.uploaded_at, report.uploaded_by = datetime.now(UTC), user
    accounts.log(session, user, "report_uploaded", filename(report), detail(report))
    session.commit()
    return report_out(report, report)
