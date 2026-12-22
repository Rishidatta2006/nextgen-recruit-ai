"""
Focused isolated regression suite for Step 9B-2:
  - Confidentiality: extra_forbidden loc sanitization (no attacker-supplied
    field names echoed), applicant response scrubbing, admin routes preserved
  - Coding session ownership & active-session guards on run-code,
    next-question, next, and submit-code
  - Deterministic question identity across refresh/resume & unassigned rejection
  - Duplicate submission blocking & post-Judge0 lock revalidation (interleaved
    session closure and duplicate submission race)
  - Lifecycle consistency across MCQ completion and coding endpoints

Uses synthetic fixtures, isolated in-memory SQLite databases, and mocked
Judge0 responses only. Never contacts MySQL, Judge0, Ollama, or external APIs.
"""

import json
import os
import secrets
import sys
from pathlib import Path
from unittest.mock import AsyncMock, patch

import pytest
from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ.setdefault("DATABASE_URL", "mysql+pymysql://unused:unused@127.0.0.1:1/unused_primary")
os.environ.setdefault("EXAM_DATABASE_URL", "mysql+pymysql://unused:unused@127.0.0.1:1/unused_exam")
os.environ.setdefault("SECRET_KEY", secrets.token_urlsafe(48))
os.environ.setdefault("ENVIRONMENT", "test")

from app.config import assessment_config  # noqa: E402
from app.database import Base, get_db  # noqa: E402
from app.exam_database import ExamBase, get_exam_db  # noqa: E402
from app.models.applicant import ApplicantProfile  # noqa: E402
from app.models.application import Application  # noqa: E402
from app.models.coding_question import CodingDifficulty, CodingQuestion  # noqa: E402
from app.models.coding_submission import CodingStatus, CodingSubmission  # noqa: E402
from app.models.exam import ExamSession, ExamStatus  # noqa: E402
from app.models.exam_question import ExamQuestion  # noqa: E402
from app.models.job import Job  # noqa: E402
from app.models.question_bank import (  # noqa: E402
    DifficultyLevel,
    QuestionBank,
    QuestionType,
    ValidationStatus,
)
from app.models.recruiter import RecruiterProfile  # noqa: E402
from app.models.user import User  # noqa: E402
from app.routes import coding_admin, exam, exam_coding_routes, question_admin  # noqa: E402
from app.utils.security import create_access_token, hash_password  # noqa: E402
from app.utils.validation_errors import (  # noqa: E402
    is_confidential_question_admin_path,
    sanitize_question_admin_validation_errors,
)


@pytest.fixture()
def lc_env(monkeypatch):
    for var in (assessment_config.ENV_MCQ_ENABLED, assessment_config.ENV_CODING_ENABLED):
        monkeypatch.delenv(var, raising=False)

    h_engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    e_engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    HSession = sessionmaker(bind=h_engine)
    ESession = sessionmaker(bind=e_engine)
    Base.metadata.create_all(bind=h_engine)
    ExamBase.metadata.create_all(bind=e_engine)

    db = HSession()
    exam_db = ESession()

    pw = hash_password("TestPass123!")
    app_a = User(name="App A", email="appa@lc.local", password=pw, role="applicant")
    app_b = User(name="App B", email="appb@lc.local", password=pw, role="applicant")
    admin = User(name="Admin", email="admin@lc.local", password=pw, role="superadmin")
    db.add_all([app_a, app_b, admin])
    db.commit()

    ap_a = ApplicantProfile(user_id=app_a.user_id, education="BS", skills="Python", experience="2y")
    ap_b = ApplicantProfile(user_id=app_b.user_id, education="BS", skills="Python", experience="2y")
    rec_user = User(name="Rec", email="rec@lc.local", password=pw, role="recruiter")
    db.add_all([ap_a, ap_b, rec_user])
    db.commit()
    rp = RecruiterProfile(user_id=rec_user.user_id, company_name="LC Co", company_email="rec@lc.local", verification_status=1)
    db.add(rp)
    db.commit()

    job = Job(recruiter_id=rp.recruiter_id, title="Engineer", description="APIs", required_skills="Python", status=1)
    db.add(job)
    db.commit()

    application_a = Application(applicant_id=ap_a.applicant_id, job_id=job.job_id, ats_score=85.0, eligibility_status=1)
    application_b = Application(applicant_id=ap_b.applicant_id, job_id=job.job_id, ats_score=85.0, eligibility_status=1)
    db.add_all([application_a, application_b])
    db.commit()

    es_active = ExamSession(application_id=application_a.application_id, status=ExamStatus.in_progress)
    es_closed = ExamSession(application_id=application_a.application_id, status=ExamStatus.submitted)
    es_expired = ExamSession(application_id=application_a.application_id, status=ExamStatus.expired)
    es_blocked = ExamSession(application_id=application_a.application_id, status=ExamStatus.blocked)
    db.add_all([es_active, es_closed, es_expired, es_blocked])
    db.commit()

    q1 = CodingQuestion(
        title="Q1 Assigned",
        description="First usable",
        difficulty=CodingDifficulty.easy,
        language="python",
        allowed_languages=["python"],
        sample_input="1",
        sample_output="1",
        hidden_test_cases=[{"input": "HIDDEN_IN_1", "expected_output": "HIDDEN_OUT_1"}],
        time_limit=1.0,
    )
    q2 = CodingQuestion(
        title="Q2 Unassigned",
        description="Second usable",
        difficulty=CodingDifficulty.medium,
        language="python",
        allowed_languages=["python"],
        hidden_test_cases=[{"input": "HIDDEN_IN_2", "expected_output": "HIDDEN_OUT_2"}],
        time_limit=1.0,
    )
    exam_db.add_all([q1, q2])
    exam_db.commit()

    # Seed 8 approved valid MCQs for lifecycle tests
    for i, d in enumerate([DifficultyLevel.easy] * 2 + [DifficultyLevel.medium] * 4 + [DifficultyLevel.hard] * 2, start=1):
        exam_db.add(
            QuestionBank(
                question_text=f"MCQ #{i}?",
                skill_tag="Python",
                difficulty_level=d,
                question_type=QuestionType.MCQ,
                option_a="A", option_b="B", option_c="C", option_d="D",
                correct_answer="B",
                validation_status=ValidationStatus.approved,
            )
        )
    exam_db.commit()

    app = FastAPI()

    @app.exception_handler(RequestValidationError)
    async def _scoped_handler(request, exc):
        if is_confidential_question_admin_path(request.url.path):
            return JSONResponse(
                status_code=422,
                content={"detail": sanitize_question_admin_validation_errors(exc.errors())},
            )
        return JSONResponse(status_code=422, content={"detail": str(exc)})

    for r in (coding_admin.router, question_admin.router, exam.router, exam_coding_routes.router):
        app.include_router(r)
    app.dependency_overrides[get_db] = lambda: (yield db)
    app.dependency_overrides[get_exam_db] = lambda: (yield exam_db)

    def hdr(user):
        return {"Authorization": f"Bearer {create_access_token({'user_id': user.user_id, 'role': user.role})}"}

    yield {
        "client": TestClient(app),
        "db": db,
        "exam_db": exam_db,
        "HSession": HSession,
        "hdr": hdr,
        "users": {"app_a": app_a, "app_b": app_b, "admin": admin},
        "apps": {"a": application_a, "b": application_b},
        "exams": {"active": es_active, "closed": es_closed, "expired": es_expired, "blocked": es_blocked},
        "qs": {"q1": q1, "q2": q2},
    }

    h_engine.dispose()
    e_engine.dispose()


def test_validation_error_sanitizer_redacts_extra_forbidden_field_names(lc_env):
    c, hdr, u = lc_env["client"], lc_env["hdr"], lc_env["users"]
    top_sentinel = "ATTACKER_TOP_FIELD_SENTINEL"
    nested_sentinel = "ATTACKER_NESTED_FIELD_SENTINEL"

    r_mcq = c.post(
        "/admin/questions",
        json={
            "question_text": "Q?",
            "skill_tag": "Python",
            "difficulty_level": "easy",
            "question_type": "MCQ",
            "option_a": "A", "option_b": "B", "option_c": "C", "option_d": "D",
            "correct_answer": "A",
            top_sentinel: "value",
        },
        headers=hdr(u["admin"]),
    )
    assert r_mcq.status_code == 422
    assert top_sentinel not in r_mcq.text
    assert r_mcq.json()["detail"][0]["loc"] == ["body", "<unexpected_field>"]

    r_coding = c.post(
        "/coding-questions",
        json={
            "title": "Valid Title",
            "description": "Valid Desc",
            "difficulty": "easy",
            "allowed_languages": ["python"],
            "hidden_test_cases": [{"input": "1", "expected_output": "1", nested_sentinel: "v"}],
            "time_limit": 1.0,
        },
        headers=hdr(u["admin"]),
    )
    assert r_coding.status_code == 422
    assert nested_sentinel not in r_coding.text
    assert r_coding.json()["detail"][0]["loc"][-1] == "<unexpected_field>"

    # Admin management remains intact and retains confidential fields for superadmin
    r_list = c.get("/coding-questions", headers=hdr(u["admin"]))
    assert r_list.status_code == 200
    assert r_list.json()[0]["hidden_test_cases"][0]["input"] == "HIDDEN_IN_1"


def test_run_code_requires_owned_active_exam_session(lc_env, monkeypatch):
    monkeypatch.setenv(assessment_config.ENV_CODING_ENABLED, "true")
    c, hdr, u, exams = lc_env["client"], lc_env["hdr"], lc_env["users"], lc_env["exams"]

    # Missing/invalid exam_id rejected (422)
    assert c.post("/exam/run-code", json={"code": "print(1)", "language": "python"}, headers=hdr(u["app_a"])).status_code == 422
    assert c.post("/exam/run-code", json={"exam_id": True, "code": "print(1)", "language": "python"}, headers=hdr(u["app_a"])).status_code == 422
    assert c.post("/exam/run-code", json={"exam_id": 0, "code": "print(1)", "language": "python"}, headers=hdr(u["app_a"])).status_code == 422

    # Ownership & status enforced BEFORE invoking Judge0
    with patch("app.routes.exam_coding_routes.run_code_judge0", new=AsyncMock(return_value={"stdout": "1", "status": "success"})) as mock_run:
        assert c.post("/exam/run-code", json={"exam_id": exams["active"].exam_id, "code": "print(1)", "language": "python"}, headers=hdr(u["app_b"])).status_code == 403
        assert c.post("/exam/run-code", json={"exam_id": 99999, "code": "print(1)", "language": "python"}, headers=hdr(u["app_a"])).status_code == 404
        assert c.post("/exam/run-code", json={"exam_id": exams["closed"].exam_id, "code": "print(1)", "language": "python"}, headers=hdr(u["app_a"])).status_code == 409
        assert c.post("/exam/run-code", json={"exam_id": exams["expired"].exam_id, "code": "print(1)", "language": "python"}, headers=hdr(u["app_a"])).status_code == 409
        assert c.post("/exam/run-code", json={"exam_id": exams["blocked"].exam_id, "code": "print(1)", "language": "python"}, headers=hdr(u["app_a"])).status_code == 403
        assert mock_run.call_count == 0

        r_ok = c.post("/exam/run-code", json={"exam_id": exams["active"].exam_id, "code": "print(1)", "language": "python"}, headers=hdr(u["app_a"]))
        assert r_ok.status_code == 200
        assert mock_run.call_count == 1


def test_deterministic_assignment_refresh_unassigned_rejection_and_closed_session(lc_env, monkeypatch):
    monkeypatch.setenv(assessment_config.ENV_CODING_ENABLED, "true")
    c, db, hdr, u, exams, qs = (
        lc_env["client"], lc_env["db"], lc_env["hdr"],
        lc_env["users"], lc_env["exams"], lc_env["qs"],
    )

    # Repeated next-question / next calls return the exact same deterministic question without hidden cases
    r1 = c.get(f"/exam/{exams['active'].exam_id}/next-question", headers=hdr(u["app_a"]))
    r2 = c.get(f"/exam/{exams['active'].exam_id}/next-question", headers=hdr(u["app_a"]))
    r3 = c.post(f"/exam/{exams['active'].exam_id}/next", headers=hdr(u["app_a"]))
    assert r1.status_code == r2.status_code == r3.status_code == 200
    assert r1.json()["id"] == r2.json()["id"] == r3.json()["question"]["id"] == qs["q1"].id
    assert "HIDDEN_" not in json.dumps(r1.json())

    # Closed / expired / blocked sessions reject question fetch and advance
    for key, code in (("closed", 409), ("expired", 409), ("blocked", 403)):
        assert c.get(f"/exam/{exams[key].exam_id}/next-question", headers=hdr(u["app_a"])).status_code == code
        assert c.post(f"/exam/{exams[key].exam_id}/next", headers=hdr(u["app_a"])).status_code == code

    # Submitting unassigned question q2 is rejected (400) with zero DB writes
    r_wrong = c.post(
        "/exam/submit-code",
        json={"exam_id": exams["active"].exam_id, "question_id": qs["q2"].id, "code": "print(1)", "language": "python"},
        headers=hdr(u["app_a"]),
    )
    assert r_wrong.status_code == 400
    assert db.query(CodingSubmission).count() == 0

    # Submitting closed/expired/blocked sessions is rejected
    for key, code in (("closed", 409), ("expired", 409), ("blocked", 403)):
        assert c.post(
            "/exam/submit-code",
            json={"exam_id": exams[key].exam_id, "question_id": qs["q1"].id, "code": "print(1)", "language": "python"},
            headers=hdr(u["app_a"]),
        ).status_code == code


def test_post_judge0_lock_revalidation_and_mcq_coding_lifecycle(lc_env, monkeypatch):
    monkeypatch.setenv(assessment_config.ENV_MCQ_ENABLED, "true")
    monkeypatch.setenv(assessment_config.ENV_CODING_ENABLED, "true")
    c, db, exam_db, HSession, hdr, u, exams, qs, apps = (
        lc_env["client"], lc_env["db"], lc_env["exam_db"], lc_env["HSession"],
        lc_env["hdr"], lc_env["users"], lc_env["exams"], lc_env["qs"], lc_env["apps"],
    )

    valid_eval = {
        "error": None, "error_kind": None, "status": "passed",
        "passed_tests": 1, "total_tests": 1, "score_percentage": 100.0,
        "total_time": 0.02, "max_memory": 512.0,
        "results": [{"id": 1, "passed": True, "status": "Accepted", "time": 0.02, "memory": 512.0, "stdout": "HIDDEN_OUT_1"}],
    }

    # 1. Interleaved session closure during Judge0 call MUST prevent persistence (409)
    async def close_mid_eval(**_kwargs):
        s2 = HSession()
        try:
            row = s2.query(ExamSession).filter_by(exam_id=exams["active"].exam_id).first()
            row.status = ExamStatus.submitted
            s2.commit()
        finally:
            s2.close()
        return valid_eval

    with patch("app.routes.exam_coding_routes.submit_code_judge0", side_effect=close_mid_eval):
        r_race_close = c.post(
            "/exam/submit-code",
            json={"exam_id": exams["active"].exam_id, "question_id": qs["q1"].id, "code": "print(1)", "language": "python"},
            headers=hdr(u["app_a"]),
        )
    assert r_race_close.status_code == 409
    assert db.query(CodingSubmission).count() == 0

    # Re-open for duplicate-submit race test
    exams["active"].status = ExamStatus.in_progress
    db.commit()

    # 2. Interleaved duplicate submission during Judge0 call MUST reject second write (409)
    async def insert_dup_mid_eval(**_kwargs):
        s2 = HSession()
        try:
            s2.add(
                CodingSubmission(
                    user_id=u["app_a"].user_id,
                    question_id=qs["q1"].id,
                    exam_id=exams["active"].exam_id,
                    code="first",
                    language="python",
                    status=CodingStatus.passed,
                    score=100.0,
                    passed_tests=1,
                    total_tests=1,
                )
            )
            s2.commit()
        finally:
            s2.close()
        return valid_eval

    with patch("app.routes.exam_coding_routes.submit_code_judge0", side_effect=insert_dup_mid_eval):
        r_race_dup = c.post(
            "/exam/submit-code",
            json={"exam_id": exams["active"].exam_id, "question_id": qs["q1"].id, "code": "second", "language": "python"},
            headers=hdr(u["app_a"]),
        )
    assert r_race_dup.status_code == 409
    assert db.query(CodingSubmission).filter_by(exam_id=exams["active"].exam_id).count() == 1

    # 3. After MCQ submission closes a fresh session, all coding routes return 409 (no contradictory mutation)
    es_fresh = ExamSession(application_id=apps["b"].application_id, status=ExamStatus.in_progress)
    db.add(es_fresh)
    db.commit()
    mcqs = exam_db.query(QuestionBank).all()
    for q in mcqs:
        db.add(ExamQuestion(exam_id=es_fresh.exam_id, question_id=q.question_id))
    db.commit()

    r_mcq_sub = c.post(
        f"/exam/submit/{es_fresh.exam_id}",
        json={"answers": [{"question_id": q.question_id, "answer": "B"} for q in mcqs]},
        headers=hdr(u["app_b"]),
    )
    assert r_mcq_sub.status_code == 200
    assert r_mcq_sub.json()["shortlisted"] is False
    assert "correct_answer" not in r_mcq_sub.text

    assert c.get(f"/exam/{es_fresh.exam_id}/next-question", headers=hdr(u["app_b"])).status_code == 409
    assert c.post(f"/exam/{es_fresh.exam_id}/next", headers=hdr(u["app_b"])).status_code == 409
    assert c.post("/exam/run-code", json={"exam_id": es_fresh.exam_id, "code": "print(1)", "language": "python"}, headers=hdr(u["app_b"])).status_code == 409
    assert c.post(
        "/exam/submit-code",
        json={"exam_id": es_fresh.exam_id, "question_id": qs["q1"].id, "code": "print(1)", "language": "python"},
        headers=hdr(u["app_b"]),
    ).status_code == 409
