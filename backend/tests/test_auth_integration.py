"""
Isolated authentication integration tests for Step 5B.

Safety guarantees:
  - Never imports app.main (no startup create_all / ALTER TABLE against real DBs).
  - Never reads .env or connects to MySQL, Redis, Ollama, SMTP, or external services.
  - Uses synthetic DATABASE_URL / EXAM_DATABASE_URL / SECRET_KEY before app imports.
  - Overrides get_db with an isolated in-memory SQLite (StaticPool) database.
  - Uses real passlib pbkdf2_sha256 hashing and real HS256 JWT creation/validation.
  - Notes SQLite limitations: collation/case-sensitivity and concurrent MySQL
    InnoDB unique-key races differ from SQLite and must be verified on MySQL.
"""

import logging
import os
import secrets
import sys
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from jose import jwt
from sqlalchemy import create_engine
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

TEST_SECRET = secrets.token_urlsafe(48)
os.environ["DATABASE_URL"] = "mysql+pymysql://unused:unused@127.0.0.1:1/unused_primary"
os.environ["EXAM_DATABASE_URL"] = "mysql+pymysql://unused:unused@127.0.0.1:1/unused_exam"
os.environ["SECRET_KEY"] = TEST_SECRET
os.environ["ENVIRONMENT"] = "testing"


@pytest.fixture()
def auth_env():
    from app.database import Base, get_db
    from app.models.applicant import ApplicantProfile
    from app.models.recruiter import RecruiterProfile
    from app.models.user import User
    from app.routes import auth
    from app.utils import rate_limit
    from app.utils.security import ALGORITHM, hash_password

    rate_limit._request_log.clear()

    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Session = sessionmaker(bind=engine)
    Base.metadata.create_all(bind=engine)
    db = Session()

    # Pre-seed one superadmin account directly (cannot self-register)
    sadmin = User(
        name="Platform Superadmin",
        email="superadmin@example.com",
        password=hash_password("SuperPass1!"),
        role="superadmin",
        email_verified=True,
    )
    db.add(sadmin)
    db.commit()
    db.refresh(sadmin)

    app = FastAPI()
    app.include_router(auth.router)

    def _get_db():
        yield db

    app.dependency_overrides[get_db] = _get_db

    yield {
        "client": TestClient(app),
        "db": db,
        "Session": Session,
        "sadmin": sadmin,
        "User": User,
        "ApplicantProfile": ApplicantProfile,
        "RecruiterProfile": RecruiterProfile,
        "rate_limit": rate_limit,
        "ALGORITHM": ALGORITHM,
    }

    rate_limit._request_log.clear()
    db.close()
    engine.dispose()


def test_register_applicant_and_recruiter_contracts(auth_env):
    c, db = auth_env["client"], auth_env["db"]
    User = auth_env["User"]
    ApplicantProfile = auth_env["ApplicantProfile"]
    RecruiterProfile = auth_env["RecruiterProfile"]

    r_app = c.post(
        "/auth/register",
        json={
            "name": "  Alice Applicant  ",
            "email": "Alice.Test@EXAMPLE.COM",
            "password": "Password1",
            "role": "applicant",
        },
    )
    assert r_app.status_code == 200
    body_app = r_app.json()
    assert body_app["success"] is True
    assert "access_token" not in body_app["data"]
    assert set(body_app["data"].keys()) == {"user_id", "name", "role"}
    assert body_app["data"]["name"] == "Alice Applicant"
    assert body_app["data"]["role"] == "applicant"

    u_app = db.query(User).filter(User.user_id == body_app["data"]["user_id"]).first()
    assert u_app.email == "alice.test@example.com"
    assert u_app.email_verified is False
    assert u_app.password != "Password1"
    assert u_app.password.startswith("$pbkdf2-sha256$")
    assert db.query(ApplicantProfile).count() == 0

    r_rec = c.post(
        "/auth/register",
        json={
            "name": "Bob Recruiter",
            "email": "bob@example.com",
            "password": "Password1",
            "role": "recruiter",
        },
    )
    assert r_rec.status_code == 200
    body_rec = r_rec.json()
    assert body_rec["data"]["role"] == "recruiter"
    assert "access_token" not in body_rec["data"]
    assert db.query(RecruiterProfile).count() == 0


def test_register_duplicate_and_integrity_error_handling(auth_env):
    c, db = auth_env["client"], auth_env["db"]
    payload = {
        "name": "Dup User",
        "email": "Dup.User@example.com",
        "password": "Password1",
        "role": "applicant",
    }
    assert c.post("/auth/register", json=payload).status_code == 200

    # Different casing must still be rejected as duplicate email
    dup = {**payload, "email": "dup.user@EXAMPLE.COM"}
    r_dup = c.post("/auth/register", json=dup)
    assert r_dup.status_code == 400
    assert r_dup.json()["detail"] == "Email already registered"

    # Simulated concurrent UNIQUE constraint on users.email -> 400 + rollback
    email_err = IntegrityError(
        "INSERT",
        {},
        Exception("UNIQUE constraint failed: users.email"),
    )
    with patch.object(db, "commit", side_effect=email_err):
        r_race = c.post(
            "/auth/register",
            json={
                "name": "Race User",
                "email": "race@example.com",
                "password": "Password1",
                "role": "applicant",
            },
        )
    assert r_race.status_code == 400
    assert r_race.json()["detail"] == "Email already registered"

    # Unrelated IntegrityError must NOT be misclassified as duplicate email
    other_err = IntegrityError(
        "INSERT",
        {},
        Exception("NOT NULL constraint failed: users.other_col"),
    )
    with patch.object(db, "commit", side_effect=other_err):
        r_other = c.post(
            "/auth/register",
            json={
                "name": "Other Error",
                "email": "other@example.com",
                "password": "Password1",
                "role": "applicant",
            },
        )
    assert r_other.status_code == 500
    assert "other_col" not in r_other.json()["detail"]
    assert "Email already registered" not in r_other.json()["detail"]


def test_register_validation_and_superadmin_blocked(auth_env):
    c = auth_env["client"]
    base = {"name": "Valid User", "email": "val@example.com", "password": "Password1", "role": "applicant"}

    assert c.post("/auth/register", json={**base, "role": "superadmin"}).status_code == 403
    assert c.post("/auth/register", json={**base, "email": "not-an-email"}).status_code == 422
    assert c.post("/auth/register", json={**base, "name": "A"}).status_code == 422
    assert c.post("/auth/register", json={**base, "name": "A" * 101}).status_code == 422
    assert c.post("/auth/register", json={**base, "password": "Short1A"}).status_code == 422
    assert c.post("/auth/register", json={**base, "password": "lowercase1"}).status_code == 422
    assert c.post("/auth/register", json={**base, "password": "UPPERCASE1"}).status_code == 422
    assert c.post("/auth/register", json={**base, "password": "NoDigitsHere"}).status_code == 422


def test_login_roles_generic_errors_and_log_privacy(auth_env, caplog):
    c = auth_env["client"]

    # Register applicant + recruiter
    assert c.post("/auth/register", json={"name": "App One", "email": "app1@example.com", "password": "Password1", "role": "applicant"}).status_code == 200
    assert c.post("/auth/register", json={"name": "Rec One", "email": "rec1@example.com", "password": "Password1", "role": "recruiter"}).status_code == 200

    with caplog.at_level(logging.INFO, logger="app.routes.auth"):
        for email, password, expected_role in [
            ("app1@example.com", "Password1", "applicant"),
            ("REC1@EXAMPLE.COM", "Password1", "recruiter"),
            ("superadmin@example.com", "SuperPass1!", "superadmin"),
        ]:
            resp = c.post("/auth/login", json={"email": email, "password": password})
            assert resp.status_code == 200
            data = resp.json()["data"]
            assert set(data.keys()) == {"access_token", "token_type", "user_id", "user_name", "role"}
            assert data["token_type"] == "bearer"
            assert data["role"] == expected_role

        # Generic 401 identical for unknown email and wrong password
        r_unknown = c.post("/auth/login", json={"email": "ghost@example.com", "password": "Password1"})
        r_wrong = c.post("/auth/login", json={"email": "app1@example.com", "password": "WrongPassword9"})
        assert r_unknown.status_code == 401
        assert r_wrong.status_code == 401
        assert r_unknown.json()["detail"] == r_wrong.json()["detail"] == "Invalid email or password"

    joined_logs = "\n".join(rec.getMessage() for rec in caplog.records)
    for sensitive in ("app1@example.com", "rec1@example.com", "ghost@example.com", "superadmin@example.com", "Password1", "SuperPass1!", "WrongPassword9"):
        assert sensitive.lower() not in joined_logs.lower()


def test_me_jwt_validation_and_deleted_user(auth_env):
    c, db, User, alg = auth_env["client"], auth_env["db"], auth_env["User"], auth_env["ALGORITHM"]

    reg = c.post("/auth/register", json={"name": "Me User", "email": "me@example.com", "password": "Password1", "role": "applicant"})
    user_id = reg.json()["data"]["user_id"]
    login = c.post("/auth/login", json={"email": "me@example.com", "password": "Password1"})
    token = login.json()["data"]["access_token"]

    # Valid JWT
    r_ok = c.get("/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert r_ok.status_code == 200
    assert r_ok.json() == {
        "success": True,
        "data": {"user_id": user_id, "name": "Me User", "email": "me@example.com", "role": "applicant"},
    }

    # Missing header -> HTTPBearer auto_error returns 403
    assert c.get("/auth/me").status_code == 403
    # Invalid / tampered JWT -> 401
    assert c.get("/auth/me", headers={"Authorization": "Bearer not.a.jwt"}).status_code == 401
    assert c.get("/auth/me", headers={"Authorization": f"Bearer {token[:-2]}xx"}).status_code == 401

    # Expired JWT -> 401
    expired = jwt.encode(
        {"user_id": user_id, "role": "applicant", "exp": datetime.now(timezone.utc) - timedelta(minutes=5)},
        TEST_SECRET,
        algorithm=alg,
    )
    assert c.get("/auth/me", headers={"Authorization": f"Bearer {expired}"}).status_code == 401

    # Missing user_id claim -> 401
    no_uid = jwt.encode(
        {"role": "applicant", "exp": datetime.now(timezone.utc) + timedelta(minutes=5)},
        TEST_SECRET,
        algorithm=alg,
    )
    assert c.get("/auth/me", headers={"Authorization": f"Bearer {no_uid}"}).status_code == 401

    # Deleted user -> 401
    db.query(User).filter(User.user_id == user_id).delete()
    db.commit()
    assert c.get("/auth/me", headers={"Authorization": f"Bearer {token}"}).status_code == 401


def test_auth_rate_limits_enforced(auth_env):
    c, rl = auth_env["client"], auth_env["rate_limit"]

    # Register limit: 5 per hour
    rl._request_log.clear()
    for i in range(5):
        resp = c.post(
            "/auth/register",
            json={"name": f"User {i}", "email": f"u{i}@example.com", "password": "Password1", "role": "applicant"},
        )
        assert resp.status_code == 200
    r_reg_limited = c.post(
        "/auth/register",
        json={"name": "User Six", "email": "u6@example.com", "password": "Password1", "role": "applicant"},
    )
    assert r_reg_limited.status_code == 429
    assert r_reg_limited.headers.get("Retry-After") == "3600"

    # Login limit: 10 per minute
    rl._request_log.clear()
    for _ in range(10):
        resp = c.post("/auth/login", json={"email": "nobody@example.com", "password": "WrongPassword1"})
        assert resp.status_code == 401
    r_login_limited = c.post("/auth/login", json={"email": "nobody@example.com", "password": "WrongPassword1"})
    assert r_login_limited.status_code == 429
    assert r_login_limited.headers.get("Retry-After") == "60"
