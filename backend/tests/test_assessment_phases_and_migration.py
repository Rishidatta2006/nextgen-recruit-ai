"""
Isolated regression tests for Step 9B-2.1 minimal assessment lifecycle:
  - End-to-end MCQ -> coding -> completed phase transitions on ExamSession
  - Durable single coding-question assignment (assigned_coding_question_id)
  - No premature closure after MCQ; no silent swap if bound question is missing
  - Server-authoritative expires_at deadline enforcement (no auto-grading)
  - Superadmin-only deadline extension & accommodation recovery
  - Explicit additive migration script (dry-run, apply, idempotency, target guard)

Uses isolated SQLite databases and mocked Judge0 only. Never touches MySQL.
"""

import os
import secrets
import sys
from datetime import datetime, timedelta
from pathlib import Path
from unittest.mock import AsyncMock, patch

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, text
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
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.coding_question import CodingDifficulty, CodingQuestion  # noqa: E402
from app.models.coding_submission import CodingSubmission  # noqa: E402
from app.models.exam import ExamSession, ExamStatus  # noqa: E402
from app.models.job import Job  # noqa: E402
from app.models.question_bank import (  # noqa: E402
    DifficultyLevel,
    QuestionBank,
    QuestionType,
    ValidationStatus,
)
from app.models.recruiter import RecruiterProfile  # noqa: E402
from app.models.result import ExamResult  # noqa: E402
from app.models.user import User  # noqa: E402
from app.routes import exam, exam_coding_routes  # noqa: E402
from app.scripts.migrate_exam_lifecycle import (  # noqa: E402
    apply_exam_lifecycle_migration,
    plan_exam_lifecycle_migration,
)
from app.utils.security import create_access_token, hash_password  # noqa: E402


@pytest.fixture()
def phase_env(monkeypatch):
    monkeypatch.setenv(assessment_config.ENV_MCQ_ENABLED, "true")
    monkeypatch.setenv(assessment_config.ENV_CODING_ENABLED, "true")

    h_engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    e_engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    HSession = sessionmaker(bind=h_engine)
    ESession = sessionmaker(bind=e_engine)
    Base.metadata.create_all(bind=h_engine)
    ExamBase.metadata.create_all(bind=e_engine)

    db = HSession()
    exam_db = ESession()

    pw = hash_password("TestPass123!")
    app_u = User(name="App", email="app@phase.local", password=pw, role="applicant")
    rec_u = User(name="Rec", email="rec@phase.local", password=pw, role="recruiter")
    adm_u = User(name="Admin", email="admin@phase.local", password=pw, role="superadmin")
    db.add_all([app_u, rec_u, adm_u])
    db.commit()

    ap = ApplicantProfile(user_id=app_u.user_id, education="BS", skills="Python", experience="2y")
    rp = RecruiterProfile(user_id=rec_u.user_id, company_name="P Co", company_email="rec@phase.local", verification_status=1)
    db.add_all([ap, rp])
    db.commit()

    job = Job(recruiter_id=rp.recruiter_id, title="Engineer", description="APIs", required_skills="Python", status=1)
    db.add(job)
    db.commit()

    application = Application(applicant_id=ap.applicant_id, job_id=job.job_id, ats_score=85.0, eligibility_status=1)
    db.add(application)
    db.commit()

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
    q1 = CodingQuestion(
        id=10,
        title="Bound Q",
        description="First bound coding question",
        difficulty=CodingDifficulty.easy,
        language="python",
        allowed_languages=["python"],
        hidden_test_cases=[{"input": "1", "expected_output": "1"}],
        time_limit=1.0,
    )
    q2 = CodingQuestion(
        id=20,
        title="Other Q",
        description="Second coding question",
        difficulty=CodingDifficulty.medium,
        language="python",
        allowed_languages=["python"],
        hidden_test_cases=[{"input": "2", "expected_output": "2"}],
        time_limit=1.0,
    )
    exam_db.add_all([q1, q2])
    exam_db.commit()

    app = FastAPI()
    app.include_router(exam.router)
    app.include_router(exam_coding_routes.router)
    app.dependency_overrides[get_db] = lambda: (yield db)
    app.dependency_overrides[get_exam_db] = lambda: (yield exam_db)

    def hdr(user):
        return {"Authorization": f"Bearer {create_access_token({'user_id': user.user_id, 'role': user.role})}"}

    yield {
        "client": TestClient(app),
        "db": db,
        "exam_db": exam_db,
        "hdr": hdr,
        "users": {"app": app_u, "rec": rec_u, "admin": adm_u},
        "application": application,
        "qs": {"q1": q1, "q2": q2},
    }

    h_engine.dispose()
    e_engine.dispose()


def test_full_mcq_to_coding_to_completed_lifecycle_and_durable_binding(phase_env):
    c, db, exam_db, hdr, u, application, qs = (
        phase_env["client"], phase_env["db"], phase_env["exam_db"],
        phase_env["hdr"], phase_env["users"], phase_env["application"], phase_env["qs"],
    )

    # Start assigns MCQs + durable coding question (id=10) + server deadline
    r_start = c.post(f"/exam/start/{application.application_id}", headers=hdr(u["app"]))
    assert r_start.status_code == 200
    s_body = r_start.json()
    exam_id = s_body["exam_id"]
    assert s_body["assessment_phase"] == "mcq"
    assert s_body["has_coding_phase"] is True
    assert s_body["expires_at"] and s_body["expires_at"].endswith("Z")

    es = db.query(ExamSession).filter_by(exam_id=exam_id).first()
    assert es.assigned_coding_question_id == qs["q1"].id
    assert es.assessment_phase == "mcq"
    assert es.status == ExamStatus.in_progress

    # Coding phase blocked while MCQ phase is still incomplete
    assert c.get(f"/exam/{exam_id}/next-question", headers=hdr(u["app"])).status_code == 409
    assert c.post("/exam/run-code", json={"exam_id": exam_id, "code": "print(1)", "language": "python"}, headers=hdr(u["app"])).status_code == 409
    assert c.post("/exam/submit-code", json={"exam_id": exam_id, "question_id": qs["q1"].id, "code": "print(1)", "language": "python"}, headers=hdr(u["app"])).status_code == 409

    # Submit MCQ -> advances to 'coding', KEEPS status=in_progress and end_time=None!
    mcq_ids = [q["question_id"] for q in s_body["questions"]]
    r_mcq = c.post(
        f"/exam/submit/{exam_id}",
        json={"answers": [{"question_id": qid, "answer": "B"} for qid in mcq_ids]},
        headers=hdr(u["app"]),
    )
    assert r_mcq.status_code == 200
    assert r_mcq.json()["assessment_phase"] == "coding"
    assert r_mcq.json()["shortlisted"] is False

    db.refresh(es)
    assert es.status == ExamStatus.in_progress
    assert es.assessment_phase == "coding"
    assert es.end_time is None
    assert db.query(ExamResult).filter_by(exam_id=exam_id).count() == 1

    # Duplicate MCQ submit rejected (409)
    assert c.post(
        f"/exam/submit/{exam_id}",
        json={"answers": [{"question_id": qid, "answer": "B"} for qid in mcq_ids]},
        headers=hdr(u["app"]),
    ).status_code == 409

    # Resume during coding phase does NOT re-expose MCQ questions
    r_res = c.get(f"/exam/session/{application.application_id}", headers=hdr(u["app"]))
    assert r_res.status_code == 200
    assert r_res.json()["status"] == "in_progress"
    assert r_res.json()["assessment_phase"] == "coding"
    assert r_res.json()["questions"] == []

    # Even if a LOWER-ID coding question is inserted later, bound ID=10 MUST remain sticky!
    q0 = CodingQuestion(
        id=1,
        title="New Lower ID",
        description="Added after assignment",
        difficulty=CodingDifficulty.easy,
        language="python",
        allowed_languages=["python"],
        hidden_test_cases=[{"input": "0", "expected_output": "0"}],
        time_limit=1.0,
    )
    exam_db.add(q0)
    exam_db.commit()

    r_nq = c.get(f"/exam/{exam_id}/next-question", headers=hdr(u["app"]))
    assert r_nq.status_code == 200
    assert r_nq.json()["id"] == qs["q1"].id

    # Submitting the new lower-ID or another question is rejected (400)
    assert c.post(
        "/exam/submit-code",
        json={"exam_id": exam_id, "question_id": q0.id, "code": "print(0)", "language": "python"},
        headers=hdr(u["app"]),
    ).status_code == 400

    # Technical Judge0 outage keeps coding phase open with zero partial writes!
    err_eval = {"error": "Unavailable", "error_kind": "timeout", "status": "error", "passed_tests": None, "total_tests": 1, "score_percentage": None, "total_time": None, "max_memory": None, "results": []}
    with patch("app.routes.exam_coding_routes.submit_code_judge0", new=AsyncMock(return_value=err_eval)):
        r_err = c.post(
            "/exam/submit-code",
            json={"exam_id": exam_id, "question_id": qs["q1"].id, "code": "print(1)", "language": "python"},
            headers=hdr(u["app"]),
        )
    assert r_err.status_code == 503
    db.refresh(es)
    assert es.status == ExamStatus.in_progress
    assert es.assessment_phase == "coding"
    assert es.end_time is None
    assert db.query(CodingSubmission).count() == 0

    # Valid coding evaluation finalizes the ENTIRE assessment atomically!
    ok_eval = {
        "error": None, "error_kind": None, "status": "passed",
        "passed_tests": 1, "total_tests": 1, "score_percentage": 100.0,
        "total_time": 0.02, "max_memory": 256.0,
        "results": [{"id": 1, "passed": True, "status": "Accepted", "time": 0.02, "memory": 256.0}],
    }
    with patch("app.routes.exam_coding_routes.submit_code_judge0", new=AsyncMock(return_value=ok_eval)):
        r_code = c.post(
            "/exam/submit-code",
            json={"exam_id": exam_id, "question_id": qs["q1"].id, "code": "print(1)", "language": "python"},
            headers=hdr(u["app"]),
        )
    assert r_code.status_code == 200
    assert r_code.json()["score"] == 100.0

    db.refresh(es)
    assert es.status == ExamStatus.submitted
    assert es.assessment_phase == "completed"
    assert es.end_time is not None
    assert db.query(Application).filter_by(application_id=application.application_id).first().recruiter_decision is None
    decisions = [a.decision for a in db.query(AuditLog).order_by(AuditLog.log_id.asc()).all()]
    assert decisions == ["mcq_submitted", "assessment_completed"]

    # After completion, coding & MCQ actions are rejected
    assert c.get(f"/exam/{exam_id}/next-question", headers=hdr(u["app"])).status_code == 409
    assert c.post("/exam/submit-code", json={"exam_id": exam_id, "question_id": qs["q1"].id, "code": "print(1)", "language": "python"}, headers=hdr(u["app"])).status_code == 409
    assert c.get(f"/exam/session/{application.application_id}", headers=hdr(u["app"])).json()["assessment_phase"] == "completed"


def test_missing_bound_coding_question_fails_closed_without_swapping(phase_env):
    c, db, exam_db, hdr, u, application, qs = (
        phase_env["client"], phase_env["db"], phase_env["exam_db"],
        phase_env["hdr"], phase_env["users"], phase_env["application"], phase_env["qs"],
    )
    es = ExamSession(
        application_id=application.application_id,
        status=ExamStatus.in_progress,
        assessment_phase="coding",
        assigned_coding_question_id=qs["q1"].id,
        expires_at=datetime.utcnow() + timedelta(minutes=30),
    )
    db.add(es)
    db.commit()

    # Delete the bound question (id=10); q2 (id=20) still exists and MUST NOT be swapped in!
    exam_db.delete(qs["q1"])
    exam_db.commit()

    assert c.get(f"/exam/{es.exam_id}/next-question", headers=hdr(u["app"])).status_code == 503
    assert c.post(
        "/exam/submit-code",
        json={"exam_id": es.exam_id, "question_id": qs["q2"].id, "code": "print(2)", "language": "python"},
        headers=hdr(u["app"]),
    ).status_code == 503


def test_deadline_expiry_and_superadmin_accommodation_recovery(phase_env):
    c, db, hdr, u, application, qs = (
        phase_env["client"], phase_env["db"], phase_env["hdr"],
        phase_env["users"], phase_env["application"], phase_env["qs"],
    )

    # Start and force deadline into the past
    r_start = c.post(f"/exam/start/{application.application_id}", headers=hdr(u["app"]))
    exam_id = r_start.json()["exam_id"]
    es = db.query(ExamSession).filter_by(exam_id=exam_id).first()
    es.expires_at = datetime.utcnow() - timedelta(minutes=5)
    db.commit()

    # Expired session transitions cleanly to expired with NO ExamResult created
    assert c.get(f"/exam/session/{application.application_id}", headers=hdr(u["app"])).status_code == 409
    db.refresh(es)
    assert es.status == ExamStatus.expired
    assert es.end_time is not None
    assert db.query(ExamResult).count() == 0

    # Non-superadmins cannot extend deadlines
    assert c.post(f"/exam/{exam_id}/extend-deadline", json={"minutes": 30, "reason": "Try"}, headers=hdr(u["app"])).status_code == 403
    assert c.post(f"/exam/{exam_id}/extend-deadline", json={"minutes": 30, "reason": "Try"}, headers=hdr(u["rec"])).status_code == 403

    # Superadmin grants accommodation extension -> cleanly reopens expired session!
    r_ext = c.post(
        f"/exam/{exam_id}/extend-deadline",
        json={"minutes": 30, "reason": "Network outage and extra-time accommodation", "is_accommodation": True},
        headers=hdr(u["admin"]),
    )
    assert r_ext.status_code == 200
    assert r_ext.json()["status"] == "in_progress"
    assert r_ext.json()["extra_time_minutes"] == 30

    # Resume now works again and preserves original assigned questions
    r_res = c.get(f"/exam/session/{application.application_id}", headers=hdr(u["app"]))
    assert r_res.status_code == 200
    assert r_res.json()["status"] == "in_progress"
    assert r_res.json()["total_questions"] == 8

    # Blocked and submitted sessions CANNOT be reopened
    es.status = ExamStatus.blocked
    db.commit()
    assert c.post(
        f"/exam/{exam_id}/extend-deadline",
        json={"minutes": 15, "reason": "Should fail"},
        headers=hdr(u["admin"]),
    ).status_code == 409


def test_explicit_migration_script_dry_run_apply_idempotent_and_target_guard(tmp_path):
    db_file = tmp_path / "nextgen_hiring_dev.sqlite"
    eng = create_engine(f"sqlite:///{db_file}")

    # Create pre-9B-2.1 exam_sessions table without the 4 new columns
    with eng.begin() as conn:
        conn.execute(
            text(
                "CREATE TABLE exam_sessions ("
                "exam_id INTEGER PRIMARY KEY AUTOINCREMENT, "
                "application_id INTEGER NOT NULL, "
                "start_time TIMESTAMP, "
                "end_time TIMESTAMP NULL, "
                "status VARCHAR(20) DEFAULT 'in_progress')"
            )
        )
        conn.execute(text("INSERT INTO exam_sessions (application_id, status) VALUES (42, 'in_progress')"))

    # Dry-run plans 4 additive statements without modifying schema
    dry = apply_exam_lifecycle_migration(eng, apply=False, allow_sqlite_for_tests=True)
    assert dry["applied"] is False
    assert dry["compatible"] is False
    assert dry["missing_columns"] == [
        "assigned_coding_question_id",
        "assessment_phase",
        "expires_at",
        "extra_time_minutes",
    ]
    assert len(dry["statements"]) == 4
    assert len(inspect(eng).get_columns("exam_sessions")) == 5

    # Apply adds all 4 columns cleanly and preserves existing row defaults
    applied = apply_exam_lifecycle_migration(eng, apply=True, allow_sqlite_for_tests=True)
    assert applied["applied"] is True
    assert applied["compatible"] is True
    assert applied["missing_columns"] == []

    with eng.connect() as conn:
        row = conn.execute(text("SELECT application_id, status, assigned_coding_question_id, assessment_phase, expires_at, extra_time_minutes FROM exam_sessions")).fetchone()
    assert row == (42, "in_progress", None, "mcq", None, 0)

    # Idempotent re-run performs zero statements
    second = plan_exam_lifecycle_migration(eng)
    assert second["compatible"] is True
    assert second["statements"] == []

    # Unapproved remote/non-dev target is strictly refused
    bad_eng = create_engine("mysql+pymysql://unused:unused@10.0.0.5:3306/prod_db")
    with pytest.raises(RuntimeError, match="refused"):
        apply_exam_lifecycle_migration(bad_eng, apply=False)
    bad_eng.dispose()
    eng.dispose()


def test_coding_required_start_refuses_mcq_only_downgrade_and_inflight_deadline(phase_env):
    c, db, exam_db, hdr, u, application, qs = (
        phase_env["client"], phase_env["db"], phase_env["exam_db"],
        phase_env["hdr"], phase_env["users"], phase_env["application"], phase_env["qs"],
    )

    # 1. With ASSESSMENT_CODING_ENABLED=true and ZERO usable coding questions,
    #    POST /exam/start MUST return 503 instead of silently creating an MCQ-only session!
    saved_q1, saved_q2 = qs["q1"], qs["q2"]
    exam_db.query(CodingQuestion).delete()
    exam_db.commit()

    r_no_coding = c.post(f"/exam/start/{application.application_id}", headers=hdr(u["app"]))
    assert r_no_coding.status_code == 503
    assert db.query(ExamSession).count() == 0

    # Restore coding question and test in-flight valid evaluation finishing past expires_at
    q_restored = CodingQuestion(
        id=10,
        title="Bound Q",
        description="Restored",
        difficulty=CodingDifficulty.easy,
        language="python",
        allowed_languages=["python"],
        hidden_test_cases=[{"input": "1", "expected_output": "1"}],
        time_limit=1.0,
    )
    exam_db.add(q_restored)
    exam_db.commit()

    fixed_start = datetime(2026, 12, 22, 12, 0, 0)
    es = ExamSession(
        application_id=application.application_id,
        status=ExamStatus.in_progress,
        assessment_phase="coding",
        assigned_coding_question_id=q_restored.id,
        expires_at=fixed_start + timedelta(seconds=5),  # deadline at 12:00:05
    )
    db.add(es)
    db.commit()

    clock = {"now": fixed_start + timedelta(seconds=2)}  # submitted on time at 12:00:02

    class _FakeDT(datetime):
        @classmethod
        def utcnow(cls):
            return clock["now"]

    async def slow_valid_eval(**_kwargs):
        # Advance wall clock PAST expires_at (12:00:12 > 12:00:05) during Judge0 execution
        clock["now"] = fixed_start + timedelta(seconds=12)
        return {
            "error": None, "error_kind": None, "status": "passed",
            "passed_tests": 1, "total_tests": 1, "score_percentage": 100.0,
            "total_time": 0.05, "max_memory": 256.0,
            "results": [{"id": 1, "passed": True, "status": "Accepted", "time": 0.05, "memory": 256.0}],
        }

    with (
        patch("app.routes.exam_coding_routes.datetime", _FakeDT),
        patch("app.routes.exam_coding_routes.submit_code_judge0", side_effect=slow_valid_eval),
    ):
        r_ok = c.post(
            "/exam/submit-code",
            json={"exam_id": es.exam_id, "question_id": q_restored.id, "code": "print(1)", "language": "python"},
            headers=hdr(u["app"]),
        )
    assert r_ok.status_code == 200
    assert r_ok.json()["score"] == 100.0
    db.refresh(es)
    assert es.status == ExamStatus.submitted
    assert es.assessment_phase == "completed"


def test_step10b_assessment_availability_and_persistent_mcq_summary(phase_env, monkeypatch):
    """
    Step 10B focused backend tests:
      - GET /applicant/assessment-availability reflects exact server flags (default False)
        and enforces applicant-only authorization (403 for non-applicants).
      - GET /exam/session/{application_id} restores mcq_result on coding/completed phases,
        preserves legitimate zero scores, and omits ambiguous/duplicate/invalid rows.
    """
    from app.routes import applicant as applicant_routes

    c, db, hdr, u, a = (
        phase_env["client"],
        phase_env["db"],
        phase_env["hdr"],
        phase_env["users"],
        phase_env["application"],
    )
    c.app.include_router(applicant_routes.router)

    # 1. Default disabled flags (all False) + applicant-only guard
    monkeypatch.setenv("ASSESSMENT_MCQ_ENABLED", "false")
    monkeypatch.setenv("ASSESSMENT_CODING_ENABLED", "false")
    monkeypatch.setenv("ASSESSMENT_AI_INTERVIEW_ENABLED", "false")

    avail_off = c.get("/applicant/assessment-availability", headers=hdr(u["app"]))
    assert avail_off.status_code == 200
    assert avail_off.json() == {
        "success": True,
        "data": {
            "mcq_enabled": False,
            "coding_enabled": False,
            "ai_interview_enabled": False,
        },
    }
    assert c.get("/applicant/assessment-availability", headers=hdr(u["admin"])).status_code == 403

    # Reflect individual enabled flags accurately
    monkeypatch.setenv("ASSESSMENT_MCQ_ENABLED", "true")
    monkeypatch.setenv("ASSESSMENT_AI_INTERVIEW_ENABLED", "true")
    avail_on = c.get("/applicant/assessment-availability", headers=hdr(u["app"])).json()["data"]
    assert avail_on == {
        "mcq_enabled": True,
        "coding_enabled": False,
        "ai_interview_enabled": True,
    }

    # 2. Legitimate zero-score MCQ summary restored in coding phase
    es = ExamSession(
        application_id=a.application_id,
        status=ExamStatus.in_progress,
        assessment_phase="coding",
        assigned_coding_question_id=1,
        expires_at=datetime.utcnow() + timedelta(minutes=30),
    )
    db.add(es)
    db.commit()
    db.add(ExamResult(
        exam_id=es.exam_id,
        score=0,
        total_questions=8,
        percentage=0.0,
        status="fail",
        shortlisted=False,
    ))
    db.commit()

    sess_resp = c.get(f"/exam/session/{a.application_id}", headers=hdr(u["app"]))
    assert sess_resp.status_code == 200
    body = sess_resp.json()
    assert body["assessment_phase"] == "coding"
    assert body["questions"] == []
    assert body["mcq_result"] == {
        "score": 0,
        "total_questions": 8,
        "percentage": 0.0,
        "status": "fail",
    }

    # Completed phase also restores mcq_result without exposing answers
    es.status = ExamStatus.submitted
    es.assessment_phase = "completed"
    db.commit()
    done_resp = c.get(f"/exam/session/{a.application_id}", headers=hdr(u["app"]))
    assert done_resp.status_code == 200
    assert done_resp.json()["mcq_result"]["score"] == 0
    assert done_resp.json()["questions"] == []

    # Ambiguous duplicate ExamResult rows -> omit mcq_result (None) rather than guessing
    db.add(ExamResult(
        exam_id=es.exam_id,
        score=5,
        total_questions=8,
        percentage=62.5,
        status="pass",
        shortlisted=False,
    ))
    db.commit()
    ambig_resp = c.get(f"/exam/session/{a.application_id}", headers=hdr(u["app"]))
    assert ambig_resp.status_code == 200
    assert ambig_resp.json()["mcq_result"] is None
