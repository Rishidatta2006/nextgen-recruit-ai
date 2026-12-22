"""
Isolated regression tests for Step 2 backend security hardening.

Safety guarantees:
  - Never imports app.main (prevents startup create_all / ALTER TABLE against real DBs).
  - Never reads .env or connects to MySQL, Redis, Ollama, Whisper, or Judge0.
  - Configures ephemeral in-memory SQLite URLs and a random SECRET_KEY before app imports.
  - Does NOT mock passlib or authentication dependencies. If passlib (or email-validator)
    is missing from the active Python environment, auth/endpoint tests fail honestly.
  - Mocks only external execution/AI services (Judge0, Ollama, AI code review, Redis).
"""

import importlib
import os
import random
import secrets
import sys
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import BigInteger, create_engine, event
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool


# SQLite only auto-increments INTEGER PRIMARY KEY (not BIGINT).
# Registered strictly inside this test module so MySQL production models stay untouched.
@compiles(BigInteger, "sqlite")
def _compile_bigint_sqlite(element, compiler, **kw):
    return "INTEGER"

# Ensure backend/ is importable without altering global environment
BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

# Set isolated lazy placeholder URLs BEFORE any app.* module is imported.
# SQLAlchemy does not open a connection at create_engine() time; all route DB
# dependencies are overridden with in-memory SQLite engines inside isolated_env.
os.environ["DATABASE_URL"] = "mysql+pymysql://unused:unused@127.0.0.1:1/unused_primary"
os.environ["EXAM_DATABASE_URL"] = "mysql+pymysql://unused:unused@127.0.0.1:1/unused_exam"
os.environ["SECRET_KEY"] = secrets.token_urlsafe(48)
os.environ["ENVIRONMENT"] = "testing"
os.environ.pop("DEMO_MODE", None)
os.environ.pop("TRUST_PROXY_HEADERS", None)
os.environ.pop("TRUSTED_PROXY_IPS", None)


# ── Pure security unit tests (no passlib dependency) ──────────────────────────

def test_demo_mode_defaults_to_false(monkeypatch):
    monkeypatch.delenv("DEMO_MODE", raising=False)
    import app.config.demo_config as demo_config
    importlib.reload(demo_config)
    assert demo_config.DEMO_MODE is False


def test_demo_mode_can_be_explicitly_enabled(monkeypatch):
    monkeypatch.setenv("DEMO_MODE", "True")
    import app.config.demo_config as demo_config
    importlib.reload(demo_config)
    assert demo_config.DEMO_MODE is True


def test_generate_meeting_link_is_randomized_and_unpredictable():
    from app.services.interview_service import generate_meeting_link

    link_1 = generate_meeting_link(42)
    link_2 = generate_meeting_link(42)
    assert link_1.startswith("https://meet.jit.si/NextGenRecruit_42_")
    assert link_2.startswith("https://meet.jit.si/NextGenRecruit_42_")
    assert link_1 != link_2
    assert "Resspar_Interview_" not in link_1
    token_part = link_1.split("NextGenRecruit_42_", 1)[1]
    assert len(token_part) >= 20


def _make_fake_request(client_host: str, xff: str | None = None):
    req = MagicMock()
    req.client.host = client_host
    req.headers = {"X-Forwarded-For": xff} if xff is not None else {}
    req.url.path = "/test"
    return req


def test_rate_limit_ignores_xff_by_default(monkeypatch):
    from fastapi import HTTPException
    from app.utils import rate_limit

    monkeypatch.delenv("TRUST_PROXY_HEADERS", raising=False)
    monkeypatch.delenv("TRUSTED_PROXY_IPS", raising=False)
    rate_limit._request_log.clear()

    # Rotate spoofed X-Forwarded-For values from the same direct peer
    rate_limit.rate_limit_check(_make_fake_request("10.0.0.5", "1.1.1.1"), limit=2, window=60, resource="login-test")
    rate_limit.rate_limit_check(_make_fake_request("10.0.0.5", "2.2.2.2"), limit=2, window=60, resource="login-test")
    with pytest.raises(HTTPException) as exc_info:
        rate_limit.rate_limit_check(_make_fake_request("10.0.0.5", "3.3.3.3"), limit=2, window=60, resource="login-test")
    assert exc_info.value.status_code == 429


def test_rate_limit_requires_explicit_trusted_proxy_ips(monkeypatch):
    from app.utils import rate_limit

    # TRUST_PROXY_HEADERS=true without TRUSTED_PROXY_IPS must still ignore XFF
    monkeypatch.setenv("TRUST_PROXY_HEADERS", "true")
    monkeypatch.delenv("TRUSTED_PROXY_IPS", raising=False)
    assert rate_limit._get_client_ip(_make_fake_request("10.0.0.5", "203.0.113.9")) == "10.0.0.5"

    # Untrusted peer must ignore XFF even when TRUSTED_PROXY_IPS is set
    monkeypatch.setenv("TRUSTED_PROXY_IPS", "10.0.0.1")
    assert rate_limit._get_client_ip(_make_fake_request("10.0.0.5", "203.0.113.9")) == "10.0.0.5"

    # Trusted proxy walks right-to-left skipping trusted hops
    assert rate_limit._get_client_ip(_make_fake_request("10.0.0.1", "198.51.100.7, 203.0.113.9")) == "203.0.113.9"


# ── Isolated FastAPI security regression fixture (uses REAL security/JWT) ─────

@pytest.fixture()
def isolated_env():
    """
    Create isolated in-memory SQLite primary & exam databases with synthetic users
    and mount ONLY the routers under test. Never touches app.main or real DBs.
    """
    from app.database import Base, get_db
    from app.exam_database import ExamBase, get_exam_db
    from app.models.applicant import ApplicantProfile
    from app.models.application import Application
    from app.models.coding_question import CodingDifficulty, CodingQuestion
    from app.models.coding_submission import CodingStatus, CodingSubmission
    from app.models.exam import ExamSession, ExamStatus
    from app.models.interview import Interview
    from app.models.job import Job
    from app.models.recruiter import RecruiterProfile
    from app.models.result import ExamResult
    from app.models.user import User
    from app.routes import (
        ai_interview,
        behavioral,
        coding_admin,
        coding_exam,
        exam,
        exam_coding_routes,
    )
    from app.utils import rate_limit
    from app.utils.security import create_access_token, hash_password

    rate_limit._request_log.clear()

    primary_engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    exam_engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    @event.listens_for(exam_engine, "connect")
    def _register_sqlite_rand(dbapi_conn, _conn_record):
        # MySQL queries use func.rand(); emulate ONLY for the isolated SQLite test DB
        dbapi_conn.create_function("rand", 0, random.random)

    PrimarySession = sessionmaker(bind=primary_engine)
    ExamSessionLocalTest = sessionmaker(bind=exam_engine)

    Base.metadata.create_all(bind=primary_engine)
    ExamBase.metadata.create_all(bind=exam_engine)

    db = PrimarySession()
    exam_db = ExamSessionLocalTest()

    # Synthetic users
    pw = hash_password("TestPass123!")
    applicant_a = User(name="Applicant A", email="appa@test.local", password=pw, role="applicant")
    applicant_b = User(name="Applicant B", email="appb@test.local", password=pw, role="applicant")
    recruiter_a = User(name="Recruiter A", email="reca@test.local", password=pw, role="recruiter")
    recruiter_b = User(name="Recruiter B", email="recb@test.local", password=pw, role="recruiter")
    superadmin = User(name="Super Admin", email="admin@test.local", password=pw, role="superadmin")
    db.add_all([applicant_a, applicant_b, recruiter_a, recruiter_b, superadmin])
    db.commit()
    for u in (applicant_a, applicant_b, recruiter_a, recruiter_b, superadmin):
        db.refresh(u)

    ap_a = ApplicantProfile(user_id=applicant_a.user_id, education="BS CS", skills="Python", experience="2y")
    ap_b = ApplicantProfile(user_id=applicant_b.user_id, education="BS CS", skills="Java", experience="3y")
    rp_a = RecruiterProfile(user_id=recruiter_a.user_id, company_name="Co A", company_email="a@test.local", verification_status=1)
    rp_b = RecruiterProfile(user_id=recruiter_b.user_id, company_name="Co B", company_email="b@test.local", verification_status=1)
    db.add_all([ap_a, ap_b, rp_a, rp_b])
    db.commit()

    job_a = Job(recruiter_id=rp_a.recruiter_id, title="Backend Eng", description="API work", required_skills="Python", status=1)
    job_b = Job(recruiter_id=rp_b.recruiter_id, title="Frontend Eng", description="UI work", required_skills="React", status=1)
    db.add_all([job_a, job_b])
    db.commit()

    # Applications covering eligibility matrix
    app_a_pass_only = Application(applicant_id=ap_a.applicant_id, job_id=job_a.job_id, ats_score=75.0, eligibility_status=1)
    app_a_shortlisted = Application(applicant_id=ap_a.applicant_id, job_id=job_a.job_id, ats_score=80.0, eligibility_status=1)
    app_a_invited = Application(applicant_id=ap_a.applicant_id, job_id=job_a.job_id, ats_score=70.0, eligibility_status=1, recruiter_decision="interview")
    app_a_ats_fail = Application(applicant_id=ap_a.applicant_id, job_id=job_a.job_id, ats_score=40.0, eligibility_status=2)
    app_b_exam = Application(applicant_id=ap_b.applicant_id, job_id=job_b.job_id, ats_score=80.0, eligibility_status=1)
    db.add_all([app_a_pass_only, app_a_shortlisted, app_a_invited, app_a_ats_fail, app_b_exam])
    db.commit()

    # Exam sessions
    exam_a_open = ExamSession(application_id=app_a_pass_only.application_id, status=ExamStatus.in_progress)
    exam_a_closed = ExamSession(application_id=app_a_shortlisted.application_id, status=ExamStatus.submitted)
    exam_a_coding_open = ExamSession(application_id=app_a_invited.application_id, status=ExamStatus.in_progress)
    exam_b_open = ExamSession(application_id=app_b_exam.application_id, status=ExamStatus.in_progress)
    db.add_all([exam_a_open, exam_a_closed, exam_a_coding_open, exam_b_open])
    db.commit()

    # Exam results: pass-only (55%, not shortlisted) vs shortlisted (80%, shortlisted=True)
    db.add(ExamResult(exam_id=exam_a_open.exam_id, score=5, total_questions=9, percentage=55.0, status="pass", shortlisted=False))
    db.add(ExamResult(exam_id=exam_a_closed.exam_id, score=8, total_questions=10, percentage=80.0, status="pass", shortlisted=True))
    db.commit()

    # Cancelled interview must NOT grant eligibility
    from datetime import datetime, timezone
    db.add(Interview(application_id=app_a_pass_only.application_id, meeting_link="https://meet.jit.si/x", scheduled_time=datetime.now(timezone.utc), status="cancelled"))
    db.commit()

    # Submissions: one linked to exam_a_open, one standalone (exam_id=None)
    sub_linked = CodingSubmission(user_id=applicant_a.user_id, question_id=1, exam_id=exam_a_open.exam_id, code="print(1)", language="python", status=CodingStatus.passed, score=100.0)
    sub_standalone = CodingSubmission(user_id=applicant_a.user_id, question_id=1, exam_id=None, code="print(2)", language="python", status=CodingStatus.passed, score=100.0)
    db.add_all([sub_linked, sub_standalone])
    db.commit()

    # Confidential coding question with hidden test case
    cq = CodingQuestion(
        title="Add Two Numbers",
        description="Sum a and b",
        difficulty=CodingDifficulty.easy,
        language="python",
        allowed_languages=["python"],
        sample_input="1 2",
        sample_output="3",
        hidden_test_cases=[{"input": "SECRET_IN", "expected_output": "SECRET_OUT"}],
        time_limit=1.0,
    )
    exam_db.add(cq)
    exam_db.commit()

    app_test = FastAPI()
    for r in (
        coding_admin.router,
        coding_exam.router,
        exam.router,
        exam_coding_routes.router,
        behavioral.router,
        ai_interview.router,
    ):
        app_test.include_router(r)

    def _override_db():
        yield db

    def _override_exam_db():
        yield exam_db

    app_test.dependency_overrides[get_db] = _override_db
    app_test.dependency_overrides[get_exam_db] = _override_exam_db

    def hdr(user):
        tok = create_access_token({"user_id": user.user_id, "role": user.role})
        return {"Authorization": f"Bearer {tok}"}

    yield {
        "client": TestClient(app_test),
        "db": db,
        "exam_db": exam_db,
        "PrimarySession": PrimarySession,
        "hdr": hdr,
        "users": {
            "applicant_a": applicant_a,
            "applicant_b": applicant_b,
            "recruiter_a": recruiter_a,
            "recruiter_b": recruiter_b,
            "superadmin": superadmin,
        },
        "apps": {
            "pass_only": app_a_pass_only,
            "shortlisted": app_a_shortlisted,
            "invited": app_a_invited,
            "ats_fail": app_a_ats_fail,
        },
        "exams": {
            "a_open": exam_a_open,
            "a_closed": exam_a_closed,
            "a_coding_open": exam_a_coding_open,
            "b_open": exam_b_open,
        },
        "subs": {
            "linked": sub_linked,
            "standalone": sub_standalone,
        },
        "question": cq,
    }

    db.close()
    exam_db.close()
    primary_engine.dispose()
    exam_engine.dispose()


# ── Coding question administration (Decision 1) ───────────────────────────────

def test_coding_admin_requires_superadmin(isolated_env):
    c, hdr, u, q = isolated_env["client"], isolated_env["hdr"], isolated_env["users"], isolated_env["question"]

    # Unauthenticated requests rejected
    assert c.get("/coding-questions").status_code in (401, 403)
    assert c.get(f"/coding-questions/{q.id}").status_code in (401, 403)
    assert c.delete(f"/coding-questions/{q.id}").status_code in (401, 403)

    # Applicant & Recruiter denied
    for role_key in ("applicant_a", "recruiter_a"):
        assert c.get("/coding-questions", headers=hdr(u[role_key])).status_code == 403
        assert c.get(f"/coding-questions/{q.id}", headers=hdr(u[role_key])).status_code == 403
        assert c.delete(f"/coding-questions/{q.id}", headers=hdr(u[role_key])).status_code == 403

    # Superadmin permitted
    resp = c.get("/coding-questions", headers=hdr(u["superadmin"]))
    assert resp.status_code == 200
    assert resp.json()[0]["hidden_test_cases"][0]["input"] == "SECRET_IN"


# ── Confidential coding test protection (Decision 3) ──────────────────────────

def test_coding_exam_hides_test_cases_and_execution_output(isolated_env, monkeypatch):
    monkeypatch.setenv("ASSESSMENT_CODING_ENABLED", "true")
    c, hdr, u, exams, q = (
        isolated_env["client"],
        isolated_env["hdr"],
        isolated_env["users"],
        isolated_env["exams"],
        isolated_env["question"],
    )

    resp = c.get("/coding-exam/question", headers=hdr(u["applicant_a"]))
    assert resp.status_code == 200
    body = resp.json()
    assert "hidden_test_cases" not in body
    assert "language" not in body
    assert "created_at" not in body
    assert body["sample_input"] == "1 2"
    assert body["sample_output"] == "3"

    mocked_eval = {
        "passed_tests": 0,
        "total_tests": 1,
        "score_percentage": 0.0,
        "total_time": 0.1,
        "max_memory": 100.0,
        "status": "failed",
        "results": [
            {
                "id": 1,
                "passed": False,
                "status": "Wrong Answer",
                "time": 0.1,
                "memory": 100.0,
                "stdout": "LEAKED_SECRET_STDIN",
                "stderr": "LEAKED_STDERR",
                "compile_output": "LEAKED_COMPILE",
            }
        ],
    }

    with patch("app.routes.exam_coding_routes.submit_code_judge0", new=AsyncMock(return_value=mocked_eval)):
        submit_resp = c.post(
            "/exam/submit-code",
            json={"exam_id": exams["a_coding_open"].exam_id, "question_id": q.id, "code": "print(input())", "language": "python"},
            headers=hdr(u["applicant_a"]),
        )
    assert submit_resp.status_code == 200
    assert submit_resp.json()["score"] == 0.0
    assert submit_resp.json()["error_kind"] is None
    tr = submit_resp.json()["test_results"][0]
    assert set(tr.keys()) == {"id", "passed", "status", "time", "memory"}
    assert "LEAKED_SECRET_STDIN" not in str(tr)


# ── Ownership checks (applicant + recruiter) ──────────────────────────────────

def test_applicant_exam_and_coding_ownership(isolated_env):
    c, hdr, u, exams, subs, q = (
        isolated_env["client"],
        isolated_env["hdr"],
        isolated_env["users"],
        isolated_env["exams"],
        isolated_env["subs"],
        isolated_env["question"],
    )

    # Applicant B cannot probe Applicant A's exam
    assert c.get(f"/exam/violations/{exams['a_open'].exam_id}", headers=hdr(u["applicant_b"])).status_code == 403
    assert c.post(
        "/exam/log",
        json={"exam_session_id": exams["a_open"].exam_id, "event_type": "TAB_SWITCH", "timestamp": "2026-12-20T10:00:00Z"},
        headers=hdr(u["applicant_b"]),
    ).status_code == 403
    assert c.get(f"/exam/{exams['a_open'].exam_id}/next-question", headers=hdr(u["applicant_b"])).status_code == 403
    assert c.post(f"/exam/{exams['a_open'].exam_id}/next", headers=hdr(u["applicant_b"])).status_code == 403
    assert c.post(
        "/exam/submit-code",
        json={"exam_id": exams["a_open"].exam_id, "question_id": q.id, "code": "print(1)", "language": "python"},
        headers=hdr(u["applicant_b"]),
    ).status_code == 403
    assert c.get(f"/coding-exam/submission/{subs['linked'].id}", headers=hdr(u["applicant_b"])).status_code == 403

    # Applicant A gets 503 on disabled violation monitoring, 200 on own historical submission
    assert c.get(f"/exam/violations/{exams['a_open'].exam_id}", headers=hdr(u["applicant_a"])).status_code == 503
    assert c.get(f"/coding-exam/submission/{subs['linked'].id}", headers=hdr(u["applicant_a"])).status_code == 200


def test_recruiter_ownership_and_no_cross_user_score_leak(isolated_env):
    c, hdr, u, exams, subs = (
        isolated_env["client"],
        isolated_env["hdr"],
        isolated_env["users"],
        isolated_env["exams"],
        isolated_env["subs"],
    )

    # Recruiter B denied on Recruiter A's exam logs, metrics, score, linked submission
    assert c.get(f"/exam/logs/{exams['a_open'].exam_id}", headers=hdr(u["recruiter_b"])).status_code == 403
    assert c.get(f"/behavioral/metrics/{exams['a_open'].exam_id}", headers=hdr(u["recruiter_b"])).status_code == 403
    assert c.get(f"/behavioral/score/{exams['a_open'].exam_id}", headers=hdr(u["recruiter_b"])).status_code == 403
    assert c.post("/behavioral/process", json={"exam_id": exams["a_open"].exam_id}, headers=hdr(u["recruiter_b"])).status_code == 403
    assert c.get(f"/coding-exam/submission/{subs['linked'].id}", headers=hdr(u["recruiter_b"])).status_code == 403

    # Standalone submissions (exam_id=None) denied for recruiters
    assert c.get(f"/coding-exam/submission/{subs['standalone'].id}", headers=hdr(u["recruiter_a"])).status_code == 403
    assert c.get(f"/coding-exam/submission/{subs['standalone'].id}", headers=hdr(u["superadmin"])).status_code == 200

    # Recruiter A receives 503 on disabled proctoring logs, 200 on own linked submission
    assert c.get(f"/exam/logs/{exams['a_open'].exam_id}", headers=hdr(u["recruiter_a"])).status_code == 503
    assert c.get(f"/coding-exam/submission/{subs['linked'].id}", headers=hdr(u["recruiter_a"])).status_code == 200

    # Behavioral score endpoints remain unconditionally disabled (503) even for owning recruiter
    from app.models.cheating_score import ExamBehavioralMetrics
    db = isolated_env["db"]
    db.add(ExamBehavioralMetrics(exam_id=exams["a_open"].exam_id, user_id=u["applicant_a"].user_id))
    db.commit()
    assert c.get(f"/behavioral/score/{u['applicant_b'].user_id}/{exams['a_open'].exam_id}", headers=hdr(u["recruiter_a"])).status_code == 503
    assert c.get(f"/behavioral/score/{u['applicant_a'].user_id}/{exams['a_open'].exam_id}", headers=hdr(u["recruiter_a"])).status_code == 503


# ── Behavioral events auth, ownership & closed exam guard (Decision 7) ────────

def test_behavioral_events_auth_ownership_and_closed_exam(isolated_env):
    c, hdr, u, exams = isolated_env["client"], isolated_env["hdr"], isolated_env["users"], isolated_env["exams"]
    event = [{"event_type": "keystroke", "payload": {"key": "char"}}]

    # Unauthenticated rejected
    assert c.post("/behavioral/events", json={"exam_id": exams["a_open"].exam_id, "events": event}).status_code in (401, 403)
    # Wrong applicant rejected
    assert c.post("/behavioral/events", json={"exam_id": exams["a_open"].exam_id, "events": event}, headers=hdr(u["applicant_b"])).status_code == 403
    # Spoofed user_id rejected
    assert c.post(
        "/behavioral/events",
        json={"exam_id": exams["a_open"].exam_id, "user_id": u["applicant_b"].user_id, "events": event},
        headers=hdr(u["applicant_a"]),
    ).status_code == 403
    # Closed (submitted) exam rejected with 409
    assert c.post(
        "/behavioral/events",
        json={"exam_id": exams["a_closed"].exam_id, "events": event},
        headers=hdr(u["applicant_a"]),
    ).status_code == 409
    # Active own exam is unconditionally disabled for legacy behavioral ingestion (503, zero writes)
    with patch("app.services.behavioral_service.get_redis", return_value=None):
        disabled_resp = c.post(
            "/behavioral/events",
            json={"exam_id": exams["a_open"].exam_id, "events": event},
            headers=hdr(u["applicant_a"]),
        )
    assert disabled_resp.status_code == 503
    from app.models.behavioral_event import BehavioralEvent
    assert isolated_env["db"].query(BehavioralEvent).count() == 0


# ── AI interview eligibility (Decision 2) ─────────────────────────────────────

def test_ai_interview_eligibility_rules(isolated_env, monkeypatch):
    monkeypatch.setenv("ASSESSMENT_AI_INTERVIEW_ENABLED", "true")
    c, hdr, u, apps = isolated_env["client"], isolated_env["hdr"], isolated_env["users"], isolated_env["apps"]

    # ATS failed -> 403
    assert c.post("/ai-interview/start", params={"application_id": apps["ats_fail"].application_id}, headers=hdr(u["applicant_a"])).status_code == 403
    # Exam pass alone (55%, not shortlisted) + cancelled interview -> 403
    assert c.post("/ai-interview/start", params={"application_id": apps["pass_only"].application_id}, headers=hdr(u["applicant_a"])).status_code == 403
    # Cross-applicant access -> 403
    assert c.post("/ai-interview/start", params={"application_id": apps["shortlisted"].application_id}, headers=hdr(u["applicant_b"])).status_code == 403

    # Shortlisted & recruiter-invited pass eligibility check (Ollama mocked)
    with patch("app.routes.ai_interview.ollama_service.generate_question_pool", return_value=[]):
        assert c.post("/ai-interview/start", params={"application_id": apps["shortlisted"].application_id}, headers=hdr(u["applicant_a"])).status_code == 200
        assert c.post("/ai-interview/start", params={"application_id": apps["invited"].application_id}, headers=hdr(u["applicant_a"])).status_code == 200

    # Terminally rejected application denied even if previously shortlisted
    db = isolated_env["db"]
    apps["shortlisted"].recruiter_decision = "reject"
    db.commit()
    assert c.post("/ai-interview/start", params={"application_id": apps["shortlisted"].application_id}, headers=hdr(u["applicant_a"])).status_code == 403


# ── Password hashing & passlib/bcrypt compatibility ───────────────────────────

def test_password_hashing_and_verification(isolated_env):
    from passlib.context import CryptContext
    from app.utils.security import hash_password, verify_password

    # Production scheme (pbkdf2_sha256)
    hashed = hash_password("StrongPass123!")
    assert hashed != "StrongPass123!"
    assert verify_password("StrongPass123!", hashed) is True
    assert verify_password("WrongPass123!", hashed) is False

    # Confirm passlib[bcrypt] compatibility too (since requirements.txt pins passlib[bcrypt])
    bcrypt_ctx = CryptContext(schemes=["bcrypt"], deprecated="auto")
    bhash = bcrypt_ctx.hash("StrongPass123!")
    assert bcrypt_ctx.verify("StrongPass123!", bhash) is True
    assert bcrypt_ctx.verify("WrongPass123!", bhash) is False


# ── Invalid & expired JWT handling ────────────────────────────────────────────

def test_invalid_and_expired_jwt_rejected(isolated_env):
    from datetime import datetime, timedelta, timezone
    from jose import jwt
    from app.utils.security import ALGORITHM, SECRET_KEY

    c, u = isolated_env["client"], isolated_env["users"]

    # Missing Authorization header -> FastAPI 0.115.6 HTTPBearer returns 403
    assert c.get("/coding-questions").status_code == 403

    # Malformed token -> 401
    assert c.get("/coding-questions", headers={"Authorization": "Bearer not-a-jwt"}).status_code == 401

    # Wrong signing key -> 401
    bad_sig = jwt.encode(
        {"user_id": u["superadmin"].user_id, "role": "superadmin", "exp": datetime.now(timezone.utc) + timedelta(minutes=5)},
        "wrong-secret-key-at-least-32-chars-long!",
        algorithm=ALGORITHM,
    )
    assert c.get("/coding-questions", headers={"Authorization": f"Bearer {bad_sig}"}).status_code == 401

    # Expired token -> 401
    expired = jwt.encode(
        {"user_id": u["superadmin"].user_id, "role": "superadmin", "exp": datetime.now(timezone.utc) - timedelta(minutes=5)},
        SECRET_KEY,
        algorithm=ALGORITHM,
    )
    assert c.get("/coding-questions", headers={"Authorization": f"Bearer {expired}"}).status_code == 401


# ── WebSocket authentication & recruiter ownership ────────────────────────────

def test_behavioral_websocket_auth_and_ownership(isolated_env):
    from starlette.websockets import WebSocketDisconnect
    from app.utils.security import create_access_token

    c, u, exams, PrimarySession = (
        isolated_env["client"],
        isolated_env["users"],
        isolated_env["exams"],
        isolated_env["PrimarySession"],
    )
    exam_id = exams["a_open"].exam_id

    def tok(user_id, role):
        return create_access_token({"user_id": user_id, "role": role})

    with patch("app.database.SessionLocal", PrimarySession):
        # Missing token -> 4001
        with pytest.raises(WebSocketDisconnect) as exc:
            with c.websocket_connect(f"/behavioral/ws/{exam_id}"):
                pass
        assert exc.value.code == 4001

        # Invalid token -> 4001
        with pytest.raises(WebSocketDisconnect) as exc:
            with c.websocket_connect(f"/behavioral/ws/{exam_id}?token=bad"):
                pass
        assert exc.value.code == 4001

        # Applicant role -> 4003
        with pytest.raises(WebSocketDisconnect) as exc:
            with c.websocket_connect(f"/behavioral/ws/{exam_id}?token={tok(u['applicant_a'].user_id, 'applicant')}"):
                pass
        assert exc.value.code == 4003

        # Deleted/non-existent user -> 4001
        with pytest.raises(WebSocketDisconnect) as exc:
            with c.websocket_connect(f"/behavioral/ws/{exam_id}?token={tok(99999, 'recruiter')}"):
                pass
        assert exc.value.code == 4001

        # Non-owning recruiter -> 4003
        with pytest.raises(WebSocketDisconnect) as exc:
            with c.websocket_connect(f"/behavioral/ws/{exam_id}?token={tok(u['recruiter_b'].user_id, 'recruiter')}"):
                pass
        assert exc.value.code == 4003

        # Non-existent exam for recruiter -> 4003 (does not leak existence)
        with pytest.raises(WebSocketDisconnect) as exc:
            with c.websocket_connect(f"/behavioral/ws/99999?token={tok(u['recruiter_a'].user_id, 'recruiter')}"):
                pass
        assert exc.value.code == 4003

        # Owning recruiter -> auth passes, monitoring WebSocket unconditionally closed (4403)
        with pytest.raises(WebSocketDisconnect) as exc:
            with c.websocket_connect(f"/behavioral/ws/{exam_id}?token={tok(u['recruiter_a'].user_id, 'recruiter')}"):
                pass
        assert exc.value.code == 4403

        # Superadmin -> auth passes, monitoring WebSocket unconditionally closed (4403)
        with pytest.raises(WebSocketDisconnect) as exc:
            with c.websocket_connect(f"/behavioral/ws/{exam_id}?token={tok(u['superadmin'].user_id, 'superadmin')}"):
                pass
        assert exc.value.code == 4403


# ── Endpoint rate limiting ────────────────────────────────────────────────────

def test_endpoint_rate_limits_enforced(isolated_env, monkeypatch):
    monkeypatch.setenv("ASSESSMENT_CODING_ENABLED", "true")
    c, hdr, u, exams = isolated_env["client"], isolated_env["hdr"], isolated_env["users"], isolated_env["exams"]

    # POST /exam/run-code limited to 20/min per user/IP (Judge0 mocked; requires active owned exam_id)
    mocked_run = {"stdout": "3\n", "stderr": None, "compile_output": None, "execution_time": 0.02, "status": "success", "status_description": "Accepted"}
    with patch("app.routes.exam_coding_routes.run_code_judge0", new=AsyncMock(return_value=mocked_run)):
        for _ in range(20):
            r = c.post("/exam/run-code", json={"exam_id": exams["a_open"].exam_id, "code": "print(3)", "language": "python", "custom_input": "1 2"}, headers=hdr(u["applicant_a"]))
            assert r.status_code == 200
            # Sample/custom input execution output preserved (Decision 3)
            assert r.json()["stdout"] == "3\n"
        r21 = c.post("/exam/run-code", json={"exam_id": exams["a_open"].exam_id, "code": "print(3)", "language": "python", "custom_input": "1 2"}, headers=hdr(u["applicant_a"]))
        assert r21.status_code == 429

    # POST /behavioral/events limited to 30/min per user/IP and unconditionally disabled (503)
    event = [{"event_type": "keystroke", "payload": {"key": "char"}}]
    with patch("app.services.behavioral_service.get_redis", return_value=None):
        for _ in range(30):
            r = c.post("/behavioral/events", json={"exam_id": exams["a_open"].exam_id, "events": event}, headers=hdr(u["applicant_a"]))
            assert r.status_code == 503
        r31 = c.post("/behavioral/events", json={"exam_id": exams["a_open"].exam_id, "events": event}, headers=hdr(u["applicant_a"]))
        assert r31.status_code == 429


# ── Legacy coding submit & next-question confidentiality ──────────────────────

def test_legacy_coding_submit_and_next_question_hide_secrets(isolated_env, monkeypatch):
    monkeypatch.setenv("ASSESSMENT_CODING_ENABLED", "true")
    c, hdr, u, exams, q = (
        isolated_env["client"],
        isolated_env["hdr"],
        isolated_env["users"],
        isolated_env["exams"],
        isolated_env["question"],
    )

    # GET /exam/{exam_id}/next-question omits hidden_test_cases (use exam with no prior submission)
    nq = c.get(f"/exam/{exams['a_coding_open'].exam_id}/next-question", headers=hdr(u["applicant_a"]))
    assert nq.status_code == 200
    assert "hidden_test_cases" not in nq.json()
    assert nq.json()["sample_input"] == "1 2"
    assert nq.json()["sample_output"] == "3"

    # Legacy POST /coding-exam/submit strips stdout/stderr/compile_output
    mocked_eval = {
        "passed_tests": 0,
        "total_tests": 1,
        "score_percentage": 0.0,
        "total_time": 0.05,
        "max_memory": 64.0,
        "status": "failed",
        "results": [
            {
                "id": 1,
                "passed": False,
                "status": "Wrong Answer",
                "time": 0.05,
                "memory": 64.0,
                "stdout": "SECRET_OUT",
                "stderr": "SECRET_ERR",
                "compile_output": "SECRET_COMPILE",
            }
        ],
    }
    with patch("app.routes.coding_exam.submit_code_judge0", new=AsyncMock(return_value=mocked_eval)):
        resp = c.post(
            "/coding-exam/submit",
            json={"question_id": q.id, "code": "print(input())", "language": "python"},
            headers=hdr(u["applicant_a"]),
        )
    assert resp.status_code == 200
    body = resp.json()
    tr = body["test_results"][0]
    assert set(tr.keys()) == {"id", "passed", "status", "time", "memory"}
    assert "SECRET_" not in str(body)

    # Subsequent retrieval contains no confidential execution output
    sub_id = body["id"]
    retrieved = c.get(f"/coding-exam/submission/{sub_id}", headers=hdr(u["applicant_a"]))
    assert retrieved.status_code == 200
    assert "SECRET_" not in str(retrieved.json())


# ── Step 2C: AI interview eligibility edge cases (stale / cancelled / resume) ─

def test_ai_interview_eligibility_edge_cases(isolated_env, monkeypatch):
    monkeypatch.setenv("ASSESSMENT_AI_INTERVIEW_ENABLED", "true")
    from datetime import datetime, timedelta, timezone
    from app.models.ai_interview_session import AIInterviewSession
    from app.models.application import Application
    from app.models.exam import ExamSession, ExamStatus
    from app.models.interview import Interview
    from app.models.result import ExamResult

    c, db, hdr, u = (
        isolated_env["client"],
        isolated_env["db"],
        isolated_env["hdr"],
        isolated_env["users"],
    )
    apps = isolated_env["apps"]
    applicant_a = u["applicant_a"]
    base_app = apps["shortlisted"]
    base_time = datetime.now(timezone.utc)

    def _new_app(ats_score=75.0, elig=1, recruiter_decision=None, shortlisted=False, interview_decision=None):
        a = Application(
            applicant_id=base_app.applicant_id,
            job_id=base_app.job_id,
            ats_score=ats_score,
            eligibility_status=elig,
            recruiter_decision=recruiter_decision,
        )
        db.add(a)
        db.commit()
        db.refresh(a)
        if shortlisted or interview_decision is not None:
            es = ExamSession(application_id=a.application_id, status=ExamStatus.submitted)
            db.add(es)
            db.commit()
            db.refresh(es)
            db.add(ExamResult(
                exam_id=es.exam_id,
                score=8 if shortlisted else 5,
                total_questions=10,
                percentage=80.0 if shortlisted else 50.0,
                status="pass",
                shortlisted=shortlisted,
                interview_decision=interview_decision,
            ))
            db.commit()
        return a

    with patch("app.routes.ai_interview.ollama_service.generate_question_pool", return_value=[]):
        # 1. Stale recruiter decision after cancellation -> 403
        stale_cancelled = _new_app(recruiter_decision="interview")
        db.add(Interview(
            application_id=stale_cancelled.application_id,
            meeting_link="https://meet.jit.si/old",
            scheduled_time=base_time + timedelta(days=1),
            status="cancelled",
            decision="pending",
            created_at=base_time,
        ))
        db.commit()
        assert c.post("/ai-interview/start", params={"application_id": stale_cancelled.application_id}, headers=hdr(applicant_a)).status_code == 403

        # 2. Completed interview with stale recruiter decision -> 403
        stale_completed = _new_app(recruiter_decision="interview")
        db.add(Interview(
            application_id=stale_completed.application_id,
            meeting_link="https://meet.jit.si/done",
            scheduled_time=base_time - timedelta(days=1),
            status="completed",
            decision="pending",
            created_at=base_time,
        ))
        db.commit()
        assert c.post("/ai-interview/start", params={"application_id": stale_completed.application_id}, headers=hdr(applicant_a)).status_code == 403

        # 3. Historical cancelled interview followed by a newly scheduled interview -> 200
        reinvited = _new_app(recruiter_decision="interview")
        db.add(Interview(
            application_id=reinvited.application_id,
            meeting_link="https://meet.jit.si/old-cancelled",
            scheduled_time=base_time + timedelta(days=1),
            status="cancelled",
            decision="pending",
            created_at=base_time - timedelta(hours=2),
        ))
        db.add(Interview(
            application_id=reinvited.application_id,
            meeting_link="https://meet.jit.si/new-scheduled",
            scheduled_time=base_time + timedelta(days=3),
            status="scheduled",
            decision="pending",
            created_at=base_time,
        ))
        db.commit()
        assert c.post("/ai-interview/start", params={"application_id": reinvited.application_id}, headers=hdr(applicant_a)).status_code == 200

        # 4. Legitimate rescheduling (updates scheduled_time on active scheduled row) -> 200
        resched = _new_app(recruiter_decision="interview")
        iv = Interview(
            application_id=resched.application_id,
            meeting_link="https://meet.jit.si/resched",
            scheduled_time=base_time + timedelta(days=2),
            status="scheduled",
            decision="pending",
            created_at=base_time,
        )
        db.add(iv)
        db.commit()
        iv.scheduled_time = base_time + timedelta(days=5)
        db.commit()
        assert c.post("/ai-interview/start", params={"application_id": resched.application_id}, headers=hdr(applicant_a)).status_code == 200

        # 5. Valid current recruiter invitation (no Interview row yet) -> 200
        current_invite = _new_app(recruiter_decision="interview")
        assert c.post("/ai-interview/start", params={"application_id": current_invite.application_id}, headers=hdr(applicant_a)).status_code == 200

        # 6. Terminally decided applications -> 403
        decided_exam = _new_app(shortlisted=True, interview_decision="selected")
        assert c.post("/ai-interview/start", params={"application_id": decided_exam.application_id}, headers=hdr(applicant_a)).status_code == 403

        decided_iv = _new_app(recruiter_decision="interview")
        db.add(Interview(
            application_id=decided_iv.application_id,
            meeting_link="https://meet.jit.si/decided",
            scheduled_time=base_time,
            status="scheduled",
            decision="rejected",
            created_at=base_time,
        ))
        db.commit()
        assert c.post("/ai-interview/start", params={"application_id": decided_iv.application_id}, headers=hdr(applicant_a)).status_code == 403

        # Shortlisted candidate whose latest interview was cancelled -> 403
        shortlisted_cancelled = _new_app(shortlisted=True)
        db.add(Interview(
            application_id=shortlisted_cancelled.application_id,
            meeting_link="https://meet.jit.si/short-cancel",
            scheduled_time=base_time + timedelta(days=1),
            status="cancelled",
            decision="pending",
            created_at=base_time,
        ))
        db.commit()
        assert c.post("/ai-interview/start", params={"application_id": shortlisted_cancelled.application_id}, headers=hdr(applicant_a)).status_code == 403

        # 7. Authorized in-progress session resumption -> 200 (resumed), then blocked after cancellation -> 403
        resume_app = _new_app(recruiter_decision="interview")
        resume_iv = Interview(
            application_id=resume_app.application_id,
            meeting_link="https://meet.jit.si/resume",
            scheduled_time=base_time + timedelta(days=1),
            status="scheduled",
            decision="pending",
            created_at=base_time,
        )
        db.add(resume_iv)
        db.commit()
        first_start = c.post("/ai-interview/start", params={"application_id": resume_app.application_id}, headers=hdr(applicant_a))
        assert first_start.status_code == 200
        assert first_start.json()["status"] == "started"

        resumed = c.post("/ai-interview/start", params={"application_id": resume_app.application_id}, headers=hdr(applicant_a))
        assert resumed.status_code == 200
        assert resumed.json()["status"] == "resumed"

        # Cancelling the interview revokes continuation on resume
        resume_iv.status = "cancelled"
        db.commit()
        assert c.post("/ai-interview/start", params={"application_id": resume_app.application_id}, headers=hdr(applicant_a)).status_code == 403

        # Confirm session record itself was not deleted/corrupted
        assert db.query(AIInterviewSession).filter(AIInterviewSession.application_id == resume_app.application_id).count() == 1

        # 8. Shortlist without interview row requires ATS >= 60% and shortlisted=True
        shortlist_ats_low = _new_app(ats_score=55.0, elig=1, shortlisted=True)
        assert c.post("/ai-interview/start", params={"application_id": shortlist_ats_low.application_id}, headers=hdr(applicant_a)).status_code == 403

        shortlist_ok = _new_app(ats_score=75.0, elig=1, shortlisted=True)
        assert c.post("/ai-interview/start", params={"application_id": shortlist_ok.application_id}, headers=hdr(applicant_a)).status_code == 200

