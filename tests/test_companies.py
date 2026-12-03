"""Empresas: cada usuario no admin ve solo los casos de su empresa; sin empresa, ninguno. El admin las crea y asigna."""

from pathlib import Path

from alembic import command
from alembic.config import Config
from argon2 import PasswordHasher
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select, text
from sqlalchemy.orm import Session, sessionmaker

from call_audit import companies
from call_audit.config import ROOT
from call_audit.persistence.models import Case, Company, User
from tests.conftest import PASSWORD, login
from tests.test_admin import admin  # noqa: F401


def make_user(db: sessionmaker[Session], email: str, role: str, company_id: str | None) -> User:
    user = User(
        email=email,
        name=email.split("@")[0],
        role=role,
        permissions=[],
        password_hash=PasswordHasher().hash(PASSWORD),
        company_id=company_id,
    )
    with db() as session, session.begin():
        session.add(user)
    return user


def other_company(db: sessionmaker[Session]) -> str:
    with db() as session, session.begin():
        return companies.create(session, "Otra").id


def first_case_id(db: sessionmaker[Session]) -> str:
    with db() as session:
        return session.scalars(select(Case.id).order_by(Case.call_id)).first()


def test_evaluator_of_another_company_sees_nothing(client: TestClient, imported: sessionmaker[Session]) -> None:
    outsider = make_user(imported, "otra@otra.cl", "evaluator", other_company(imported))
    login(client, outsider)
    assert client.get("/api/queue").json()["rows"] == []
    assert client.get("/api/agents").json() == []
    assert client.get(f"/api/cases/{first_case_id(imported)}").status_code == 404
    assert client.post("/api/queue/next", json={}).json() == {"caseId": None}


def test_user_without_company_sees_nothing(client: TestClient, imported: sessionmaker[Session]) -> None:
    login(client, make_user(imported, "suelto@ejemplo.cl", "evaluator", None))
    assert client.get("/api/queue").json()["rows"] == []
    assert client.get(f"/api/cases/{first_case_id(imported)}").status_code == 404


def test_same_company_sees_its_cases(client: TestClient, users: dict[str, User]) -> None:
    login(client, users["evaluator"])
    assert len(client.get("/api/queue").json()["rows"]) == 3


def test_supervisor_reads_only_its_company(client: TestClient, imported: sessionmaker[Session]) -> None:
    login(client, make_user(imported, "jefa@otra.cl", "supervisor", other_company(imported)))
    assert client.get("/api/kpis").json()["processed"] == 0
    assert client.get("/api/approvals").json() == []
    assert client.get("/api/evaluators/accounts").json() == []
    assert client.post("/api/approvals", json={"caseIds": [first_case_id(imported)]}).status_code == 404


def test_supervisor_invites_evaluators_into_its_company(
    client: TestClient, imported: sessionmaker[Session], users: dict[str, User]
) -> None:
    login(client, users["supervisor"])
    body = {"name": "Nueva", "email": "nueva@s4p.cl"}
    assert client.post("/api/evaluators/invite", json=body).status_code == 204
    with imported() as session:
        new = session.scalar(select(User).where(User.email == "nueva@s4p.cl"))
        assert new.company_id == users["supervisor"].company_id
    assert any(a["email"] == "nueva@s4p.cl" for a in client.get("/api/evaluators/accounts").json())


def test_verifier_without_company_is_refused(client: TestClient, imported: sessionmaker[Session]) -> None:
    login(client, make_user(imported, "verif@qubico-ejemplo.cl", "qubico_verifier", None))
    assert client.get("/api/verification").status_code == 403


def test_admin_creates_companies_and_assigns_users(
    client: TestClient,
    imported: sessionmaker[Session],
    users: dict[str, User],
    admin: User,  # noqa: F811
) -> None:
    login(client, admin)
    created = client.post("/api/admin/companies", json={"name": " Otra "})
    assert created.status_code == 201 and created.json()["name"] == "Otra"
    assert client.post("/api/admin/companies", json={"name": "Otra"}).status_code == 409
    assert client.post("/api/admin/companies", json={"name": "  "}).status_code == 422
    other = created.json()["id"]

    listed = {c["name"]: c for c in client.get("/api/admin/companies").json()}
    assert listed["S4P"]["caseCount"] == 3 and listed["S4P"]["userCount"] == 3
    assert listed["Otra"]["caseCount"] == 0

    evaluator = users["evaluator"]
    assert client.post(f"/api/admin/accounts/{evaluator.id}/company", json={"companyId": other}).status_code == 204
    account = next(a for a in client.get("/api/admin/accounts").json() if a["id"] == evaluator.id)
    assert account["company"] == {"id": other, "name": "Otra"}
    assert client.post(f"/api/admin/accounts/{admin.id}/company", json={"companyId": other}).status_code == 422
    assert client.post(f"/api/admin/accounts/{evaluator.id}/company", json={"companyId": "nope"}).status_code == 404

    assert client.patch(f"/api/admin/companies/{other}", json={"name": "S4P"}).status_code == 409
    assert client.patch(f"/api/admin/companies/{other}", json={"name": "Otra SpA"}).status_code == 204

    client.post("/api/auth/logout")
    login(client, evaluator)
    assert client.get("/api/queue").json()["rows"] == []


def test_admin_invites_with_company(client: TestClient, imported: sessionmaker[Session], admin: User) -> None:  # noqa: F811
    login(client, admin)
    with imported() as session:
        s4p = companies.by_name(session, "S4P").id
    body = {"name": "Eva", "email": "eva@s4p.cl", "role": "evaluator", "companyId": s4p}
    assert client.post("/api/admin/accounts/invite", json=body).status_code == 204
    with imported() as session:
        assert session.scalar(select(User.company_id).where(User.email == "eva@s4p.cl")) == s4p
    as_admin = {"name": "Ad", "email": "ad@qubico.cl", "role": "qubico_admin", "companyId": s4p}
    assert client.post("/api/admin/accounts/invite", json=as_admin).status_code == 422


def test_migration_assigns_s4p_cases_and_users(tmp_path: Path) -> None:
    url = f"sqlite:///{(tmp_path / 'migrated.db').as_posix()}"
    config = Config(str(ROOT / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", url)
    command.upgrade(config, "0012")
    engine = create_engine(url)
    with engine.begin() as conn:
        for uid, email, role in [
            ("u1", "ana@S4P.cl", "evaluator"),
            ("u2", "admin@s4p.cl", "qubico_admin"),
            ("u3", "otro@qubico.cl", "qubico_verifier"),
        ]:
            conn.execute(
                text(
                    "INSERT INTO users (id, email, name, role, permissions, status, created_at) "
                    "VALUES (:id, :email, 'x', :role, '[]', 'active', '2026-12-01')"
                ),
                {"id": uid, "email": email, "role": role},
            )
        conn.execute(text("INSERT INTO agents (id, name, team) VALUES ('a1', 'Ejecutivo', '')"))
        conn.execute(
            text(
                "INSERT INTO cases (id, call_id, recording, call_date, agent_id, duration_ms, products, "
                "product_sheets, transcript, call_metadata, status, queued_at) "
                "VALUES ('c1', '1', 'r', '2026-12-01', 'a1', 1000, '[]', '[]', '[]', '{}', 'pending', '2026-12-01')"
            )
        )
    command.upgrade(config, "head")
    with Session(engine) as session:
        s4p = session.scalar(select(Company).where(Company.name == "S4P"))
        assert s4p is not None
        assert session.get(Case, "c1").company_id == s4p.id
        assert session.get(User, "u1").company_id == s4p.id
        assert session.get(User, "u2").company_id is None
        assert session.get(User, "u3").company_id is None
    command.downgrade(config, "0012")


def test_changing_company_returns_held_calls_to_the_queue(
    client: TestClient,
    imported: sessionmaker[Session],
    users: dict[str, User],
    admin: User,  # noqa: F811
) -> None:
    evaluator = users["evaluator"]
    login(client, evaluator)
    taken = client.post("/api/queue/next", json={}).json()["caseId"]
    assert taken is not None
    client.post("/api/auth/logout")

    login(client, admin)
    other = other_company(imported)
    assert client.post(f"/api/admin/accounts/{evaluator.id}/company", json={"companyId": other}).status_code == 204
    with imported() as session:
        case = session.get(Case, taken)
        assert case.locked_by_id is None and case.status == "pending"
    assert client.get("/api/auth/me").json()["company"] is None  # el admin no tiene empresa
    client.post("/api/auth/logout")
    login(client, evaluator)
    assert client.get("/api/auth/me").json()["company"] == {"id": other, "name": "Otra"}
