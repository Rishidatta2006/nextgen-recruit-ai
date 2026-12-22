"""
Isolated regression suite for Step 9B-1.1:
  - Coding scoring correctness (verified test correctness 0–100 scale only)
  - Technical-error classification and fail-closed HTTP 503 handling
  - Zero fabricated fallback scores / zero behavioral penalties
  - Standalone coding cross-account exam contamination prevention
  - Strict hidden test-case, time_limit, and language validation
  - Question availability filtering (honest 503 when no usable question exists)
  - Confidentiality sentinels (zero leak of hidden inputs/outputs, raw HTTP
    bodies, submitted code, or exception internals)
  - Default-disabled server-side assessment & AI interview activation guards
  - Unconditionally disabled legacy monitoring/surveillance/decision paths
  - Preservation of admin question management, human-controlled interview
    scheduling/decisions, auth, and ownership protections
  - Historical result consumer safety (recruiter.py & coding_exam.py)

Uses synthetic fixtures, isolated in-memory SQLite databases, and mocked
httpx.AsyncClient responses. Never contacts Judge0, Ollama, MySQL, or any
external service.
"""

import asyncio
import json
import os
import random
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import AsyncMock, patch

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import BigInteger, create_engine, event, text
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool


@compiles(BigInteger, "sqlite")
def _compile_bigint_sqlite(element, compiler, **kw):
    return "INTEGER"


BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ.setdefault("DATABASE_URL", "mysql+pymysql://unused:unused@127.0.0.1:1/unused_primary")
os.environ.setdefault("EXAM_DATABASE_URL", "mysql+pymysql://unused:unused@127.0.0.1:1/unused_exam")
os.environ.setdefault("SECRET_KEY", "unit-test-secret-key-at-least-32-chars!!")
os.environ.setdefault("ENVIRONMENT", "test")

from app.config import assessment_config  # noqa: E402
from app.database import Base, get_db  # noqa: E402
from app.exam_database import ExamBase, get_exam_db  # noqa: E402
from app.models.ai_interview_session import AIInterviewAnswer, AIInterviewSession  # noqa: E402
from app.models.applicant import ApplicantProfile  # noqa: E402
from app.models.application import Application  # noqa: E402
from app.models.behavioral_event import BehavioralEvent  # noqa: E402
from app.models.cheating_score import ExamBehavioralMetrics  # noqa: E402
from app.models.coding_question import CodingDifficulty, CodingQuestion  # noqa: E402
from app.models.coding_submission import CodingStatus, CodingSubmission  # noqa: E402
from app.models.exam import ExamSession, ExamStatus  # noqa: E402
from app.models.exam_log import ExamLog  # noqa: E402
from app.models.interview import Interview  # noqa: E402
from app.models.job import Job  # noqa: E402
from app.models.notification import Notification  # noqa: E402
from app.models.question_bank import DifficultyLevel, QuestionBank, QuestionType, ValidationStatus  # noqa: E402
from app.models.recruiter import RecruiterProfile  # noqa: E402
from app.models.result import ExamResult  # noqa: E402
from app.models.user import User  # noqa: E402
from app.routes import (  # noqa: E402
    ai_interview,
    behavioral,
    coding_admin,
    coding_exam,
    exam,
    exam_coding_routes,
    interview,
    question_admin,
    recruiter,
)
from app.services import judge0_service  # noqa: E402
from app.utils.security import create_access_token, hash_password  # noqa: E402


# ── Helpers for mocking httpx.AsyncClient at the HTTP boundary ───────────────

class _FakeResponse:
    def __init__(self, status_code: int, json_data=None, raw_text: str = "", json_error: bool = False):
        self.status_code = status_code
        self._json_data = json_data
        self.text = raw_text
        self._json_error = json_error

    def json(self):
        if self._json_error:
            raise ValueError("Invalid JSON")
        return self._json_data


def _make_async_client(post_side_effect):
    class _FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def post(self, url, json=None, timeout=None):
            return await post_side_effect(url, json, timeout)

    return _FakeAsyncClient


def _j0_ok(status_id: int, desc: str, t: str = "0.05", mem: int = 1024, stdout=None, stderr=None, compile_output=None):
    return _FakeResponse(
        200,
        {
            "status": {"id": status_id, "description": desc},
            "time": t,
            "memory": mem,
            "stdout": stdout,
            "stderr": stderr,
            "compile_output": compile_output,
        },
    )


@pytest.fixture()
def assess_env(monkeypatch):
    # Guarantee clean default-disabled state unless a specific test opts in
    for var in (
        assessment_config.ENV_MCQ_ENABLED,
        assessment_config.ENV_CODING_ENABLED,
        assessment_config.ENV_AI_INTERVIEW_ENABLED,
    ):
        monkeypatch.delenv(var, raising=False)

    h_engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    e_engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False}, poolclass=StaticPool)

    @event.listens_for(e_engine, "connect")
    def _sqlite_rand(dbapi_conn, _conn_record):
        dbapi_conn.create_function("rand", 0, random.random)

    HSession = sessionmaker(bind=h_engine)
    ESession = sessionmaker(bind=e_engine)
    Base.metadata.create_all(bind=h_engine)
    ExamBase.metadata.create_all(bind=e_engine)

    db = HSession()
    exam_db = ESession()

    pw = hash_password("TestPass123!")
    app_a = User(name="App A", email="appa@assess.local", password=pw, role="applicant")
    app_b = User(name="App B", email="appb@assess.local", password=pw, role="applicant")
    rec_a = User(name="Rec A", email="reca@assess.local", password=pw, role="recruiter")
    admin = User(name="Admin", email="admin@assess.local", password=pw, role="superadmin")
    db.add_all([app_a, app_b, rec_a, admin])
    db.commit()

    ap_a = ApplicantProfile(user_id=app_a.user_id, education="BS", skills="Python", experience="2y")
    ap_b = ApplicantProfile(user_id=app_b.user_id, education="BS", skills="Java", experience="3y")
    rp_a = RecruiterProfile(user_id=rec_a.user_id, company_name="Assess Co", company_email="a@assess.local", verification_status=1)
    db.add_all([ap_a, ap_b, rp_a])
    db.commit()

    job = Job(recruiter_id=rp_a.recruiter_id, title="Backend Dev", description="APIs", required_skills="Python", status=1)
    db.add(job)
    db.commit()

    a_a = Application(applicant_id=ap_a.applicant_id, job_id=job.job_id, ats_score=80.0, eligibility_status=1, recruiter_decision="interview")
    a_b = Application(applicant_id=ap_b.applicant_id, job_id=job.job_id, ats_score=85.0, eligibility_status=1)
    db.add_all([a_a, a_b])
    db.commit()

    # Give app_b an ExamSession whose exam_id matches app_a.user_id to test cross-account isolation!
    es_a = ExamSession(application_id=a_a.application_id, status=ExamStatus.in_progress)
    es_b = ExamSession(application_id=a_b.application_id, status=ExamStatus.in_progress)
    db.add_all([es_a, es_b])
    db.commit()

    ai_sess = AIInterviewSession(
        application_id=a_a.application_id,
        applicant_id=ap_a.applicant_id,
        job_id=job.job_id,
        candidate_name="App A",
        job_title="Backend Dev",
        status="completed",
        total_questions=1,
        overall_score=70.0,
        performance_score=70.0,
        trust_score=15.0,
        suspicious_percentage=85.0,
        risk_level="HIGH",
        hiring_signal="Do Not Hire",
        total_warnings=3,
        summary_json=json.dumps({
            "summary": "Neutral summary",
            "trust_score": 15.0,
            "risk_level": "HIGH",
            "hiring_signal": "Do Not Hire",
            "suspicious_behavior_summary": "FLAGGED_SURVEILLANCE_TEXT",
        }),
        risk_triggers_json=json.dumps(["SECRET_FACE_TRIGGER"]),
        major_risk_factors_json=json.dumps(["SECRET_RISK_FACTOR"]),
        recommendation_reason="SECRET_AUTO_REJECTION",
    )
    db.add(ai_sess)
    db.commit()
    db.add(
        AIInterviewAnswer(
            session_id=ai_sess.session_id,
            question_number=1,
            question_text="Q1",
            transcript="A1",
            score=70.0,
            tab_switch_count=4,
            face_visible_pct=12.0,
            multiple_voices_detected=True,
            behavior_signal_score=10.0,
        )
    )
    db.commit()

    q_valid = CodingQuestion(
        title="Sum Two",
        description="Add two ints",
        difficulty=CodingDifficulty.easy,
        language="python,javascript",
        allowed_languages=["python", "javascript"],
        sample_input="1 2",
        sample_output="3",
        hidden_test_cases=[
            {"input": "SENTINEL_IN_1", "expected_output": "SENTINEL_OUT_1"},
            {"input": "SENTINEL_IN_2", "expected_output": "SENTINEL_OUT_2"},
            {"input": "SENTINEL_IN_3", "expected_output": "SENTINEL_OUT_3"},
            {"input": "SENTINEL_IN_4", "expected_output": "SENTINEL_OUT_4"},
        ],
        time_limit=1.5,
    )
    exam_db.add(q_valid)
    exam_db.commit()

    app = FastAPI()
    for r in (
        coding_admin.router,
        question_admin.router,
        coding_exam.router,
        exam.router,
        exam_coding_routes.router,
        behavioral.router,
        ai_interview.router,
        interview.router,
        recruiter.router,
    ):
        app.include_router(r)

    def _get_h():
        yield db

    def _get_e():
        yield exam_db

    app.dependency_overrides[get_db] = _get_h
    app.dependency_overrides[get_exam_db] = _get_e

    def hdr(user):
        tok = create_access_token({"user_id": user.user_id, "role": user.role})
        return {"Authorization": f"Bearer {tok}"}

    yield {
        "client": TestClient(app),
        "db": db,
        "exam_db": exam_db,
        "HSession": HSession,
        "hdr": hdr,
        "users": {"app_a": app_a, "app_b": app_b, "rec_a": rec_a, "admin": admin},
        "profiles": {"ap_a": ap_a, "ap_b": ap_b, "rp_a": rp_a},
        "job": job,
        "apps": {"a_a": a_a, "a_b": a_b},
        "exams": {"es_a": es_a, "es_b": es_b},
        "ai_sess": ai_sess,
        "q_valid": q_valid,
    }

    h_engine.dispose()
    e_engine.dispose()


# ── Items 1–6: Valid passing, failing, partial, 0, 100, and 0–100 scale ──────

def test_valid_pass_fail_partial_zero_hundred_and_scale(assess_env, monkeypatch):
    monkeypatch.setenv("ASSESSMENT_CODING_ENABLED", "true")
    c, db, hdr, u, q, exams = (
        assess_env["client"], assess_env["db"], assess_env["hdr"],
        assess_env["users"], assess_env["q_valid"], assess_env["exams"],
    )

    # 1 & 5: Full pass -> 100.0 (NOT 1000.0!)
    async def all_pass(_url, _json, _timeout):
        return _j0_ok(3, "Accepted", t="0.02", mem=2048, stdout="SENTINEL_OUT_LEAK")

    with patch("app.services.judge0_service.httpx.AsyncClient", _make_async_client(all_pass)):
        r_pass = c.post(
            "/exam/submit-code",
            json={"exam_id": exams["es_a"].exam_id, "question_id": q.id, "code": "SENTINEL_CODE_PASS", "language": "python"},
            headers=hdr(u["app_a"]),
        )
    assert r_pass.status_code == 200
    body_p = r_pass.json()
    assert body_p["status"] == "passed"
    assert body_p["passed_tests"] == 4
    assert body_p["total_tests"] == 4
    assert body_p["score"] == 100.0
    assert "SENTINEL_" not in json.dumps(body_p)

    # 23: No fabricated component scores persisted (stored as SQL NULL, not 0.0!)
    sub_p = db.query(CodingSubmission).filter_by(id=body_p["submission_id"]).first()
    assert sub_p.score == 100.0
    assert sub_p.efficiency_score is None
    assert sub_p.quality_score is None
    assert sub_p.ai_score is None
    assert sub_p.behavior_score is None
    assert sub_p.final_score is None
    assert sub_p.ai_review_summary is None
    assert sub_p.rank is None

    # 3: Partial evaluation -> 2/4 = 50.0 (exact 0–100 scale)
    call_idx = {"n": 0}

    async def half_pass(_url, _json, _timeout):
        call_idx["n"] += 1
        if call_idx["n"] <= 2:
            return _j0_ok(3, "Accepted", t="0.05", mem=512)
        return _j0_ok(4, "Wrong Answer", t="0.05", mem=512)

    with patch("app.services.judge0_service.httpx.AsyncClient", _make_async_client(half_pass)):
        r_part = c.post(
            "/coding-exam/submit",
            json={"question_id": q.id, "code": "print(1)", "language": "python"},
            headers=hdr(u["app_a"]),
        )
    assert r_part.status_code == 200
    body_part = r_part.json()
    assert body_part["score"] == 50.0
    assert body_part["passed_tests"] == 2
    assert body_part["total_tests"] == 4
    assert body_part["score_basis"] == "verified_test_correctness"
    assert "2 of 4" in body_part["message"]

    # 2 & 4: Complete legitimate failure -> 0/4 = 0.0 (NOT None, NOT ~450!)
    async def all_fail(_url, _json, _timeout):
        return _j0_ok(4, "Wrong Answer", t="0.01", mem=256)

    with patch("app.services.judge0_service.httpx.AsyncClient", _make_async_client(all_fail)):
        r_fail = c.post(
            "/coding-exam/submit",
            json={"question_id": q.id, "code": "print(0)", "language": "javascript"},
            headers=hdr(u["app_a"]),
        )
    assert r_fail.status_code == 200
    body_f = r_fail.json()
    assert body_f["status"] == "failed"
    assert body_f["passed_tests"] == 0
    assert body_f["total_tests"] == 4
    assert body_f["score"] == 0.0


# ── Items 7–15: Technical-error classification & zero partial writes ─────────

@pytest.mark.parametrize(
    "case_name,side_effect,expected_kind",
    [
        ("http_429", lambda _u, _j, _t: _async_val(_FakeResponse(429, raw_text="SENTINEL_RAW_429")), "rate_limited"),
        ("http_500", lambda _u, _j, _t: _async_val(_FakeResponse(500, raw_text="SENTINEL_RAW_500")), "http_error"),
        ("http_503", lambda _u, _j, _t: _async_val(_FakeResponse(503, raw_text="SENTINEL_RAW_503")), "http_error"),
        ("conn_err", lambda _u, _j, _t: _async_raise(httpx.ConnectError("SENTINEL_CONN_DETAIL")), "connection_error"),
        ("timeout", lambda _u, _j, _t: _async_raise(httpx.ReadTimeout("SENTINEL_TIMEOUT_DETAIL")), "timeout"),
        ("bad_json", lambda _u, _j, _t: _async_val(_FakeResponse(200, json_error=True, raw_text="SENTINEL_HTML")), "malformed_response"),
        ("missing_status", lambda _u, _j, _t: _async_val(_FakeResponse(200, {"time": "0.1"})), "malformed_response"),
        ("unknown_status", lambda _u, _j, _t: _async_val(_FakeResponse(200, {"status": {"id": 999, "description": "Weird"}})), "unknown_status"),
        ("engine_err_13", lambda _u, _j, _t: _async_val(_FakeResponse(200, {"status": {"id": 13, "description": "Internal Error"}})), "execution_engine_error"),
        ("in_queue_1", lambda _u, _j, _t: _async_val(_FakeResponse(200, {"status": {"id": 1, "description": "In Queue"}})), "incomplete_execution"),
        ("internal_exc", lambda _u, _j, _t: _async_raise(RuntimeError("SENTINEL_INTERNAL_EXC")), "internal_error"),
    ],
)
def test_technical_errors_never_become_candidate_failures(assess_env, monkeypatch, case_name, side_effect, expected_kind):
    monkeypatch.setenv("ASSESSMENT_CODING_ENABLED", "true")
    c, db, hdr, u, q, exams = (
        assess_env["client"], assess_env["db"], assess_env["hdr"],
        assess_env["users"], assess_env["q_valid"], assess_env["exams"],
    )

    with patch("app.services.judge0_service.httpx.AsyncClient", _make_async_client(side_effect)):
        direct = asyncio.run(
            judge0_service.submit_code_judge0("SENTINEL_CODE", "python", q.hidden_test_cases, q.time_limit)
        )
    assert direct["status"] == "error", case_name
    assert direct["error_kind"] == expected_kind, case_name
    assert direct["score_percentage"] is None
    assert direct["passed_tests"] is None
    assert direct["total_time"] is None
    assert "SENTINEL_" not in json.dumps(direct)

    before_subs = db.query(CodingSubmission).count()
    before_notifs = db.query(Notification).count()
    app_before = db.query(Application).filter_by(application_id=assess_env["apps"]["a_a"].application_id).first().recruiter_decision

    with patch("app.services.judge0_service.httpx.AsyncClient", _make_async_client(side_effect)):
        r = c.post(
            "/exam/submit-code",
            json={"exam_id": exams["es_a"].exam_id, "question_id": q.id, "code": "SENTINEL_CODE", "language": "python"},
            headers=hdr(u["app_a"]),
        )
    # 9/10/26/27: Sanitized HTTP 503, zero submissions persisted, zero notifications, zero decision mutation
    assert r.status_code == 503, case_name
    assert "SENTINEL_" not in r.text
    assert db.query(CodingSubmission).count() == before_subs
    assert db.query(Notification).count() == before_notifs
    assert db.query(Application).filter_by(application_id=assess_env["apps"]["a_a"].application_id).first().recruiter_decision == app_before


async def _async_val(v):
    return v


async def _async_raise(exc):
    raise exc


def test_mixed_valid_and_unavailable_and_gather_exception(assess_env, monkeypatch):
    monkeypatch.setenv("ASSESSMENT_CODING_ENABLED", "true")
    c, db, hdr, u, q, exams = (
        assess_env["client"], assess_env["db"], assess_env["hdr"],
        assess_env["users"], assess_env["q_valid"], assess_env["exams"],
    )

    # 14: 3 accepted + 1 timeout -> MUST return error/None, NEVER 75% partial!
    seq = {"n": 0}

    async def mixed(_url, _json, _timeout):
        seq["n"] += 1
        if seq["n"] < 4:
            return _j0_ok(3, "Accepted")
        raise httpx.ReadTimeout("timeout on test 4")

    with patch("app.services.judge0_service.httpx.AsyncClient", _make_async_client(mixed)):
        ev = asyncio.run(judge0_service.submit_code_judge0("print(1)", "python", q.hidden_test_cases, q.time_limit))
    assert ev["status"] == "error"
    assert ev["error_kind"] == "partial_unavailable"
    assert ev["score_percentage"] is None
    assert ev["passed_tests"] is None

    # 15: asyncio.gather exception -> error/None, zero DB writes
    async def boom_on_2(_client, _code, _lid, _tc, _tl, idx):
        if idx == 2:
            raise RuntimeError("SENTINEL_GATHER_BOOM")
        return {"id": idx, "category": "passed", "error_kind": None, "passed": True, "status": "Accepted", "time": 0.01, "memory": 100.0}

    with patch("app.services.judge0_service._run_single_test", side_effect=boom_on_2):
        r = c.post(
            "/exam/submit-code",
            json={"exam_id": exams["es_a"].exam_id, "question_id": q.id, "code": "SENTINEL_CODE", "language": "python"},
            headers=hdr(u["app_a"]),
        )
    assert r.status_code == 503
    assert "SENTINEL_" not in r.text
    assert db.query(CodingSubmission).count() == 0


def test_compile_and_runtime_errors_distinguished_from_infra_errors(assess_env, monkeypatch):
    monkeypatch.setenv("ASSESSMENT_CODING_ENABLED", "true")
    c, hdr, u, q, exams = (
        assess_env["client"], assess_env["hdr"], assess_env["users"], assess_env["q_valid"], assess_env["exams"],
    )

    async def compile_err(_url, _json, _timeout):
        return _j0_ok(6, "Compilation Error", t="0.0", mem=0, compile_output="SENTINEL_COMP_OUT")

    with patch("app.services.judge0_service.httpx.AsyncClient", _make_async_client(compile_err)):
        r_ce = c.post(
            "/exam/submit-code",
            json={"exam_id": exams["es_a"].exam_id, "question_id": q.id, "code": "bad syntax", "language": "python"},
            headers=hdr(u["app_a"]),
        )
    assert r_ce.status_code == 200
    assert r_ce.json()["status"] == "compile_error"
    assert r_ce.json()["score"] == 0.0
    assert "SENTINEL_COMP_OUT" not in r_ce.text

    async def runtime_err(_url, _json, _timeout):
        return _j0_ok(11, "Runtime Error (NZEC)", t="0.03", mem=512, stderr="SENTINEL_RT_ERR")

    with patch("app.services.judge0_service.httpx.AsyncClient", _make_async_client(runtime_err)):
        r_re = c.post(
            "/coding-exam/submit",
            json={"question_id": q.id, "code": "1/0", "language": "python"},
            headers=hdr(u["app_a"]),
        )
    assert r_re.status_code == 200
    assert r_re.json()["score"] == 0.0
    assert "Runtime error" in r_re.json()["message"]
    assert "SENTINEL_RT_ERR" not in r_re.text


# ── Items 16–22: Hidden test cases, time limit, language, availability ──────

def test_hidden_test_cases_empty_strings_time_limit_and_language_validation(assess_env, monkeypatch):
    monkeypatch.setenv("ASSESSMENT_CODING_ENABLED", "true")
    c, exam_db, hdr, u, q, exams = (
        assess_env["client"], assess_env["exam_db"], assess_env["hdr"],
        assess_env["users"], assess_env["q_valid"], assess_env["exams"],
    )

    # 16, 17, 18, 19: validation matrix
    assert judge0_service.validate_usable_test_cases(None) is False
    assert judge0_service.validate_usable_test_cases([]) is False
    assert judge0_service.validate_usable_test_cases({"legacy": "dict"}) is False
    assert judge0_service.validate_usable_test_cases([{"input": "a"}]) is False
    assert judge0_service.validate_usable_test_cases([{"input": 1, "expected_output": "1"}]) is False
    # Duplicate
    assert judge0_service.validate_usable_test_cases([{"input": "a", "expected_output": "1"}, {"input": "a", "expected_output": "1"}]) is False
    # Conflicting
    assert judge0_service.validate_usable_test_cases([{"input": "a", "expected_output": "1"}, {"input": "a", "expected_output": "2"}]) is False
    # Meaningful empty strings MUST be preserved as valid!
    assert judge0_service.validate_usable_test_cases([{"input": "", "expected_output": ""}]) is True

    # 20: Invalid time limits rejected
    for bad_tl in (None, True, 0, -1.0, float("nan"), float("inf"), 15.1, "1.0"):
        ok, _, _ = judge0_service.validate_time_limit(bad_tl)
        assert ok is False, f"expected invalid time_limit for {bad_tl!r}"

    # 21: Unsupported / disallowed languages rejected with 400 (never silently substituted)
    for bad_lang in ("ruby", "cpp", ""):
        r_bad = c.post(
            "/exam/submit-code",
            json={"exam_id": exams["es_a"].exam_id, "question_id": q.id, "code": "print(1)", "language": bad_lang},
            headers=hdr(u["app_a"]),
        )
        assert r_bad.status_code == 400, f"expected 400 for language={bad_lang!r}"

    # Ambiguous legacy JSON vs CSV language config fails closed (503 on standalone submit; 400 unassigned on exam submit)
    exam_db.execute(
        text(
            "INSERT INTO coding_questions (title, description, difficulty, language, allowed_languages, hidden_test_cases, time_limit) "
            "VALUES ('Ambiguous Lang', 'd', 'easy', 'python', '[\"java\"]', '[{\"input\":\"\",\"expected_output\":\"\"}]', 1.0)"
        )
    )
    exam_db.commit()
    q_amb = exam_db.query(CodingQuestion).filter_by(title="Ambiguous Lang").first()
    r_amb_standalone = c.post(
        "/coding-exam/submit",
        json={"question_id": q_amb.id, "code": "print(1)", "language": "python"},
        headers=hdr(u["app_a"]),
    )
    assert r_amb_standalone.status_code == 503
    r_amb_exam = c.post(
        "/exam/submit-code",
        json={"exam_id": exams["es_a"].exam_id, "question_id": q_amb.id, "code": "print(1)", "language": "python"},
        headers=hdr(u["app_a"]),
    )
    assert r_amb_exam.status_code == 400

    # 22: Question selection skips malformed/unusable questions; 503 when none usable
    exam_db.query(CodingQuestion).delete()
    exam_db.execute(
        text(
            "INSERT INTO coding_questions (title, description, difficulty, language, allowed_languages, hidden_test_cases, time_limit) "
            "VALUES ('Bad Q', 'd', 'easy', 'python', '[\"python\"]', '[]', 1.0)"
        )
    )
    exam_db.commit()
    assert c.get("/coding-exam/question", headers=hdr(u["app_a"])).status_code == 503
    assert c.get(f"/exam/{exams['es_a'].exam_id}/next-question", headers=hdr(u["app_a"])).status_code == 503
    assert c.post(f"/exam/{exams['es_a'].exam_id}/next", headers=hdr(u["app_a"])).status_code == 503

    # Add a valid question using meaningful empty-string case and verify it is selected cleanly
    q_empty_ok = CodingQuestion(
        title="Empty OK",
        description="Empty IO",
        difficulty=CodingDifficulty.easy,
        language="python",
        allowed_languages=["python"],
        hidden_test_cases=[{"input": "", "expected_output": ""}],
        time_limit=1.0,
    )
    exam_db.add(q_empty_ok)
    exam_db.commit()
    r_sel = c.get("/coding-exam/question", headers=hdr(u["app_a"]))
    assert r_sel.status_code == 200
    assert r_sel.json()["title"] == "Empty OK"


# ── Items 24–25: No behavioral penalty & no cross-account contamination ──────

def test_standalone_submit_does_not_touch_other_accounts_exam_or_penalize(assess_env, monkeypatch):
    monkeypatch.setenv("ASSESSMENT_CODING_ENABLED", "true")
    c, db, hdr, u, q, exams = (
        assess_env["client"], assess_env["db"], assess_env["hdr"],
        assess_env["users"], assess_env["q_valid"], assess_env["exams"],
    )

    # Create an unrelated exam's behavioral row whose exam_id EQUALS app_a.user_id!
    collision_id = u["app_a"].user_id
    # Ensure a BehavioralEvent exists under collision_id belonging to app_b
    db.add(BehavioralEvent(exam_id=collision_id, user_id=u["app_b"].user_id, event_type="paste", payload={"char_count": 500}))
    db.add(ExamBehavioralMetrics(exam_id=collision_id, user_id=u["app_b"].user_id, cheating_score=90.0, risk_level="high_risk", paste_count=5))
    db.commit()

    async def all_pass(_url, _json, _timeout):
        return _j0_ok(3, "Accepted")

    with (
        patch("app.services.judge0_service.httpx.AsyncClient", _make_async_client(all_pass)),
        patch("app.services.behavioral_service.compute_metrics", side_effect=AssertionError("Must NOT be called!")),
    ):
        r = c.post(
            "/coding-exam/submit",
            json={"question_id": q.id, "code": "print(1)", "language": "python"},
            headers=hdr(u["app_a"]),
        )
    assert r.status_code == 200
    # Full 100.0 preserved (NO cheating penalty deducted from colliding exam_id!)
    assert r.json()["score"] == 100.0

    # Unrelated exam behavioral metrics row remains completely untouched
    m_after = db.query(ExamBehavioralMetrics).filter_by(exam_id=collision_id).first()
    assert m_after.user_id == u["app_b"].user_id
    assert m_after.cheating_score == 90.0
    assert m_after.paste_count == 5
    # app_b's ExamSession remains untouched
    db.refresh(exams["es_b"])
    assert exams["es_b"].status == ExamStatus.in_progress


# ── Items 28–32: Default-disabled guards, admin/human preserved, auth intact ─

def test_default_disabled_guards_invalid_flags_and_preserved_workflows(assess_env, monkeypatch):
    c, db, hdr, u, apps, exams, q, ai_sess = (
        assess_env["client"], assess_env["db"], assess_env["hdr"],
        assess_env["users"], assess_env["apps"], assess_env["exams"],
        assess_env["q_valid"], assess_env["ai_sess"],
    )

    # 28 & 29: Invalid flag values strictly fail closed
    for bad_val in ("yes", "1", "on", "enabled", "TRUE "):
        monkeypatch.setenv("ASSESSMENT_MCQ_ENABLED", bad_val)
        monkeypatch.setenv("ASSESSMENT_CODING_ENABLED", bad_val)
        monkeypatch.setenv("ASSESSMENT_AI_INTERVIEW_ENABLED", bad_val)
        if bad_val.strip().lower() != "true":
            assert assessment_config.is_mcq_exam_enabled() is False
            assert assessment_config.is_coding_assessment_enabled() is False
            assert assessment_config.is_ai_interview_enabled() is False

    # Clear back to defaults (unset)
    for v in ("ASSESSMENT_MCQ_ENABLED", "ASSESSMENT_CODING_ENABLED", "ASSESSMENT_AI_INTERVIEW_ENABLED"):
        monkeypatch.delenv(v, raising=False)

    # Default-disabled MCQ / coding / AI interview endpoints return 503 with zero DB mutations
    before_sessions = db.query(ExamSession).count()
    before_subs = db.query(CodingSubmission).count()
    before_ai = db.query(AIInterviewSession).count()

    assert c.post(f"/exam/start/{apps['a_a'].application_id}", headers=hdr(u["app_a"])).status_code == 503
    assert c.get(f"/exam/session/{apps['a_a'].application_id}", headers=hdr(u["app_a"])).status_code == 503
    assert c.post(f"/exam/submit/{exams['es_a'].exam_id}", json={"answers": []}, headers=hdr(u["app_a"])).status_code == 503
    assert c.get("/coding-exam/question", headers=hdr(u["app_a"])).status_code == 503
    assert c.post("/coding-exam/submit", json={"question_id": q.id, "code": "print(1)", "language": "python"}, headers=hdr(u["app_a"])).status_code == 503
    assert c.get(f"/exam/{exams['es_a'].exam_id}/next-question", headers=hdr(u["app_a"])).status_code == 503
    assert c.post("/exam/run-code", json={"exam_id": exams["es_a"].exam_id, "code": "print(1)", "language": "python"}, headers=hdr(u["app_a"])).status_code == 503
    assert c.post("/exam/submit-code", json={"exam_id": exams["es_a"].exam_id, "question_id": q.id, "code": "print(1)", "language": "python"}, headers=hdr(u["app_a"])).status_code == 503
    assert c.post(f"/exam/{exams['es_a'].exam_id}/next", headers=hdr(u["app_a"])).status_code == 503
    assert c.post("/ai-interview/start", params={"application_id": apps["a_a"].application_id}, headers=hdr(u["app_a"])).status_code == 503
    assert c.get(f"/ai-interview/{ai_sess.session_id}/status", headers=hdr(u["app_a"])).status_code == 503
    assert c.post(f"/ai-interview/{ai_sess.session_id}/finish", headers=hdr(u["app_a"])).status_code == 503
    assert c.get(f"/ai-interview/{ai_sess.session_id}/summary", headers=hdr(u["app_a"])).status_code == 503
    assert c.post(f"/ai-interview/{ai_sess.session_id}/warning", data={"warning_type": "tab_switch"}, headers=hdr(u["app_a"])).status_code == 503
    assert c.post(f"/ai-interview/recruiter/session/{ai_sess.session_id}/rerun-decision", headers=hdr(u["rec_a"])).status_code == 503

    assert db.query(ExamSession).count() == before_sessions
    assert db.query(CodingSubmission).count() == before_subs
    assert db.query(AIInterviewSession).count() == before_ai

    # Historical AI interview reads withhold surveillance & automated hiring signals
    r_my = c.get("/ai-interview/my-sessions", headers=hdr(u["app_a"]))
    assert r_my.status_code == 200
    s_row = r_my.json()["sessions"][0]
    assert s_row["trust_score"] is None
    assert s_row["risk_level"] is None
    assert s_row["hiring_signal"] is None
    assert s_row["total_warnings"] is None

    r_rec_ai = c.get("/ai-interview/recruiter/sessions", headers=hdr(u["rec_a"]))
    assert r_rec_ai.status_code == 200
    rec_row = r_rec_ai.json()["sessions"][0]
    assert rec_row["trust_score"] is None
    assert rec_row["risk_level"] is None
    assert rec_row["hiring_signal"] is None
    assert rec_row["has_decision_engine"] is False
    assert "SECRET_" not in json.dumps(r_rec_ai.json())
    assert "FLAGGED_SURVEILLANCE_TEXT" not in json.dumps(r_rec_ai.json())

    r_det = c.get(f"/ai-interview/recruiter/session/{ai_sess.session_id}/decision-detail", headers=hdr(u["rec_a"]))
    assert r_det.status_code == 200
    assert r_det.json()["answers"][0]["monitoring"] is None
    assert r_det.json()["trust_score"] is None
    assert "SECRET_" not in json.dumps(r_det.json())

    # 32: Auth & ownership still enforced BEFORE returning 503
    assert c.post(f"/exam/start/{apps['a_a'].application_id}").status_code == 403
    assert c.post(f"/exam/start/{apps['a_a'].application_id}", headers=hdr(u["app_b"])).status_code == 403
    assert c.post(f"/exam/submit/{exams['es_a'].exam_id}", json={"answers": []}, headers=hdr(u["app_b"])).status_code == 403
    assert c.post("/ai-interview/start", params={"application_id": apps["a_a"].application_id}, headers=hdr(u["app_b"])).status_code == 403
    assert c.post("/exam/submit-code", json={"exam_id": exams["es_a"].exam_id, "question_id": q.id, "code": "x", "language": "python"}, headers=hdr(u["app_b"])).status_code == 403

    # 30: Administrator question management remains functional while assessments are disabled
    assert c.get("/coding-questions", headers=hdr(u["admin"])).status_code == 200
    assert c.get("/admin/questions", headers=hdr(u["admin"])).status_code == 200

    # 31: Human-controlled recruiter interview scheduling & decision remain functional
    with patch("app.routes.interview.generate_interview_questions", return_value=["Q1"]):
        r_sched = c.post(
            f"/interview/schedule/{apps['a_a'].application_id}",
            json={"scheduled_time": "2027-03-01 10:00"},
            headers=hdr(u["rec_a"]),
        )
    assert r_sched.status_code == 200
    r_dec = c.post(
        f"/ai-interview/recruiter/session/{ai_sess.session_id}/decision",
        data={"decision": "selected"},
        headers=hdr(u["rec_a"]),
    )
    assert r_dec.status_code == 200


# ── Historical result consumer safety (recruiter.py & coding_exam.py) ───────

def test_historical_coding_result_consumers_do_not_misrepresent_unverified_records(assess_env):
    c, db, hdr, u, exams, job, apps = (
        assess_env["client"], assess_env["db"], assess_env["hdr"],
        assess_env["users"], assess_env["exams"], assess_env["job"], assess_env["apps"],
    )

    # Insert an inconsistent legacy penalized submission (passed_tests=2, total_tests=4, score=20.0 != 50.0)
    sub_penalized = CodingSubmission(
        user_id=u["app_a"].user_id,
        question_id=1,
        exam_id=exams["es_a"].exam_id,
        question_number=1,
        code="print(1)",
        language="python",
        status=CodingStatus.failed,
        score=20.0,
        passed_tests=2,
        total_tests=4,
        final_score=550.0,
        behavior_score=40.0,
    )
    db.add(sub_penalized)
    db.commit()

    # Standalone GET submission withholds unverified numeric grade
    r_sub = c.get(f"/coding-exam/submission/{sub_penalized.id}", headers=hdr(u["app_a"]))
    assert r_sub.status_code == 200
    assert r_sub.json()["score"] is None
    assert r_sub.json()["score_basis"] == "unavailable"
    assert r_sub.json()["passed_tests"] is None
    assert r_sub.json()["total_tests"] is None

    # Recruiter applicants listing reports 'unavailable' with null score/counts and withheld blended fields
    r_rec = c.get(f"/recruiter/applicants/{job.job_id}", params={"filter": "all"}, headers=hdr(u["rec_a"]))
    assert r_rec.status_code == 200
    row = [x for x in r_rec.json()["data"]["applicants"] if x["application_id"] == apps["a_a"].application_id][0]
    assert row["coding_status"] == "unavailable"
    assert row["test_case_score"] is None
    assert row["coding_passed_tests"] is None
    assert row["coding_total_tests"] is None
    assert row["final_score"] is None
    assert row["behavior_score"] is None

    # Historical CodingStatus.error row also surfaces null score/counts (never failed!)
    sub_penalized.status = CodingStatus.error
    db.commit()
    r_rec_err = c.get(f"/recruiter/applicants/{job.job_id}", params={"filter": "all"}, headers=hdr(u["rec_a"]))
    row_err = [x for x in r_rec_err.json()["data"]["applicants"] if x["application_id"] == apps["a_a"].application_id][0]
    assert row_err["coding_status"] == "error"
    assert row_err["test_case_score"] is None
    assert row_err["coding_passed_tests"] is None
    assert row_err["coding_total_tests"] is None
