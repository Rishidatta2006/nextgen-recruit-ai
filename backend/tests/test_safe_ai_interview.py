"""
Targeted isolated regression tests for Step 9B-3: Safe AI Interview Backend.

Verifies:
  - Text-only candidate-controlled flow (start, resume, submit-answer, status, finish, summary)
  - Clear candidate-facing AI disclosure (processing, limitations, human review, support)
  - Audio uploads, microphone/camera/behavioral monitoring disabled (HTTP 400 / 503)
  - No false-premise authenticity_check traps in question pools or selection
  - AI service failures never fabricate scores or fail candidates (scores stay None)
  - Legitimate 0.0 AI scores are preserved end-to-end (never coerced to None)
  - Session ownership, duplicate submission (409), ordering (400), question match (400), closed session (409)
  - Completion sets all surveillance/automated-hiring fields to None and generates no auto-rejection explanation
  - Human recruiter decisions persist atomically with AuditLog entries (and roll back cleanly on failure)
  - Default-disabled ASSESSMENT_AI_INTERVIEW_ENABLED returns 503

Uses synthetic fixtures and isolated in-memory SQLite databases only.
Never contacts MySQL, Ollama, Whisper, Judge0, or any external service.
"""

import json
import os
import secrets
import sys
from pathlib import Path
from unittest.mock import patch

import pytest
from fastapi import FastAPI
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

from app.database import Base, get_db  # noqa: E402
from app.models.ai_interview_session import AIInterviewAnswer, AIInterviewSession  # noqa: E402
from app.models.applicant import ApplicantProfile  # noqa: E402
from app.models.application import Application  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.exam import ExamSession, ExamStatus  # noqa: E402
from app.models.interview import Interview  # noqa: E402
from app.models.job import Job  # noqa: E402
from app.models.recruiter import RecruiterProfile  # noqa: E402
from app.models.result import ExamResult  # noqa: E402
from app.models.user import User  # noqa: E402
from app.routes import ai_interview  # noqa: E402
from app.services import ollama_service  # noqa: E402
from app.utils.security import create_access_token, hash_password  # noqa: E402


@pytest.fixture
def env(monkeypatch):
    monkeypatch.setenv("ASSESSMENT_AI_INTERVIEW_ENABLED", "true")
    monkeypatch.delenv("SUPPORT_EMAIL", raising=False)

    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)

    def _override_get_db():
        s = TestingSessionLocal()
        try:
            yield s
        finally:
            s.close()

    app = FastAPI()
    app.include_router(ai_interview.router)
    app.dependency_overrides[get_db] = _override_get_db
    client = TestClient(app)

    db = TestingSessionLocal()
    rec_user = User(name="Recruiter One", email="rec@example.test", password=hash_password("pw"), role="recruiter", email_verified=True)
    app_a = User(name="Applicant A", email="a@example.test", password=hash_password("pw"), role="applicant", email_verified=True)
    app_b = User(name="Applicant B", email="b@example.test", password=hash_password("pw"), role="applicant", email_verified=True)
    db.add_all([rec_user, app_a, app_b])
    db.commit()

    rec_prof = RecruiterProfile(user_id=rec_user.user_id, company_name="Test Corp", verification_status=1)
    prof_a = ApplicantProfile(user_id=app_a.user_id, skills="Python, FastAPI", experience="2 years", education="BS CS")
    prof_b = ApplicantProfile(user_id=app_b.user_id, skills="Java", experience="1 year", education="BS CS")
    db.add_all([rec_prof, prof_a, prof_b])
    db.commit()

    job = Job(
        recruiter_id=rec_prof.recruiter_id,
        title="Backend Engineer",
        description="Build APIs",
        required_skills="Python, FastAPI",
        status=1,
    )
    db.add(job)
    db.commit()

    application = Application(
        applicant_id=prof_a.applicant_id,
        job_id=job.job_id,
        ats_score=80.0,
        eligibility_status=1,
        recruiter_decision="interview",
    )
    db.add(application)
    db.commit()

    def _hdr(user: User) -> dict[str, str]:
        return {"Authorization": f"Bearer {create_access_token({'user_id': user.user_id, 'role': user.role})}"}

    yield {
        "client": client,
        "db": db,
        "Session": TestingSessionLocal,
        "hdr": _hdr,
        "users": {"rec": rec_user, "a": app_a, "b": app_b},
        "profiles": {"rec": rec_prof, "a": prof_a, "b": prof_b},
        "job": job,
        "app": application,
    }

    db.close()
    engine.dispose()


def _sample_pool_with_trap():
    return [
        {
            "question": "Explain how FastAPI dependency injection works.",
            "question_type": "technical",
            "difficulty": "medium",
            "time_allowed_s": 90,
            "topic_area": "fastapi",
        },
        {
            "question": "Why does Python require manual garbage collection of HTTP headers?",
            "question_type": "authenticity_check",
            "difficulty": "complex",
            "time_allowed_s": 90,
            "topic_area": "trap",
        },
    ]


def test_default_disabled_flag_blocks_ai_interview_routes(env, monkeypatch):
    monkeypatch.setenv("ASSESSMENT_AI_INTERVIEW_ENABLED", "false")
    c, db, hdr, u, p, a = env["client"], env["db"], env["hdr"], env["users"], env["profiles"], env["app"]

    sess = AIInterviewSession(
        application_id=a.application_id,
        applicant_id=p["a"].applicant_id,
        job_id=a.job_id,
        status="in_progress",
        total_questions=0,
        max_questions=3,
        question_pool_json=json.dumps([]),
        questions_asked_json=json.dumps(["Tell me about yourself."]),
    )
    db.add(sess)
    db.commit()

    assert c.post("/ai-interview/start", params={"application_id": a.application_id}, headers=hdr(u["a"])).status_code == 503
    assert c.post(f"/ai-interview/{sess.session_id}/submit-answer", data={"response_text": "Hello", "question_number": 1}, headers=hdr(u["a"])).status_code == 503
    assert c.get(f"/ai-interview/{sess.session_id}/status", headers=hdr(u["a"])).status_code == 503
    assert c.post(f"/ai-interview/{sess.session_id}/finish", headers=hdr(u["a"])).status_code == 503
    assert c.get(f"/ai-interview/{sess.session_id}/summary", headers=hdr(u["a"])).status_code == 503


def test_ollama_service_no_traps_no_fake_scores_and_preserves_zero():
    raw_pool_json = json.dumps({
        "questions": [
            {"question": "How do you structure REST API error handling?", "question_type": "technical", "difficulty": "medium"},
            {"question": "Describe database indexing trade-offs.", "question_type": "technical", "difficulty": "medium"},
            {"question": "Explain Python async event loop fundamentals.", "question_type": "technical", "difficulty": "complex"},
            {"question": "How do you write maintainable unit tests?", "question_type": "behavioral", "difficulty": "simple"},
            {"question": "Tell me about debugging a slow query.", "question_type": "problem_solving", "difficulty": "medium"},
            {"question": "Fake false premise trap question text here?", "question_type": "authenticity_check", "difficulty": "complex"},
        ]
    })
    with patch.object(ollama_service, "_call_ollama_with_retry", return_value=raw_pool_json):
        pool = ollama_service.generate_question_pool("Backend Engineer", "Python", "2y exp")
    assert len(pool) == 5
    assert all(q["question_type"] != "authenticity_check" for q in pool)
    assert ollama_service._generate_domain_traps("Backend Engineer", "Python") == []

    # Ollama failure / empty output -> None scores (zero fabricated baseline or 10.0 penalty)
    with patch.object(ollama_service, "_call_ollama_with_retry", return_value=""):
        res_fail = ollama_service.evaluate_answer("Q?", "A detailed real response with many words.", 7, 10.0)
    assert res_fail["evaluation_available"] is False
    for key in ("score", "confidence_score", "skill_match_score", "clarity_score", "reasoning_score", "consistency_score"):
        assert res_fail[key] is None
    assert res_fail["behavioral_risk_flag"] is False

    # Short text also yields None (never punitive 10.0)
    with patch.object(ollama_service, "_call_ollama_with_retry", return_value=""):
        res_short = ollama_service.evaluate_answer("Q?", "Hi", 1, 1.0)
    assert res_short["score"] is None

    # Legitimate 0.0 score preserved
    zero_json = json.dumps({
        "score": 0,
        "confidence_score": 0.0,
        "skill_match_score": 0,
        "clarity_score": 0,
        "reasoning_score": 0,
        "consistency_score": 0,
        "feedback": "Response did not address the question.",
        "strength": "",
        "weakness": "Off-topic",
    })
    with patch.object(ollama_service, "_call_ollama_with_retry", return_value=zero_json):
        res_zero = ollama_service.evaluate_answer("Q?", "Unrelated answer text", 3, 5.0)
    assert res_zero["evaluation_available"] is True
    assert res_zero["score"] == 0.0
    assert res_zero["confidence_score"] == 0.0
    assert res_zero["skill_match_score"] == 0.0
    assert res_zero["consistency_score"] == 0.0


def test_text_interview_full_flow_with_disclosure_and_no_monitoring(env):
    c, db, hdr, u, a = env["client"], env["db"], env["hdr"], env["users"], env["app"]

    with patch("app.routes.ai_interview.ollama_service.generate_question_pool", return_value=_sample_pool_with_trap()):
        start = c.post("/ai-interview/start", params={"application_id": a.application_id}, headers=hdr(u["a"]))
    assert start.status_code == 200
    sdata = start.json()
    sid = sdata["session_id"]
    assert sdata["status"] == "started"
    assert sdata["input_mode"] == "text"
    assert sdata["monitoring_enabled"] is False
    disc = sdata["ai_disclosure"]
    assert disc["camera_required"] is False
    assert disc["microphone_required"] is False
    assert "human recruiter" in disc["human_review"].lower()
    assert "support" in disc and "@" not in disc["support"]

    # Stored pool must have stripped authenticity_check traps
    sess_row = db.query(AIInterviewSession).filter(AIInterviewSession.session_id == sid).first()
    stored_pool = json.loads(sess_row.question_pool_json)
    assert all(q["question_type"] != "authenticity_check" for q in stored_pool)

    # Resume returns exact same pending question
    resumed = c.post("/ai-interview/start", params={"application_id": a.application_id}, headers=hdr(u["a"]))
    assert resumed.status_code == 200
    assert resumed.json()["status"] == "resumed"
    assert resumed.json()["session_id"] == sid
    assert resumed.json()["first_question"] == sdata["first_question"]

    # Audio upload rejected with 400
    audio_resp = c.post(
        f"/ai-interview/{sid}/submit-answer",
        data={"response_text": "My answer", "question_number": 1},
        files={"audio": ("ans.webm", b"\x00" * 200, "audio/webm")},
        headers=hdr(u["a"]),
    )
    assert audio_resp.status_code == 400

    # Blank and oversized text rejected with 400
    assert c.post(f"/ai-interview/{sid}/submit-answer", data={"response_text": "   ", "question_number": 1}, headers=hdr(u["a"])).status_code == 400
    assert c.post(f"/ai-interview/{sid}/submit-answer", data={"response_text": "x" * 10001, "question_number": 1}, headers=hdr(u["a"])).status_code == 400

    # Ownership check, out-of-order check, mismatched question text check
    assert c.post(f"/ai-interview/{sid}/submit-answer", data={"response_text": "Hi", "question_number": 1}, headers=hdr(u["b"])).status_code == 403
    assert c.post(f"/ai-interview/{sid}/submit-answer", data={"response_text": "Hi", "question_number": 2}, headers=hdr(u["a"])).status_code == 400
    assert c.post(f"/ai-interview/{sid}/submit-answer", data={"response_text": "Hi", "question_number": 1, "question_text": "Wrong question"}, headers=hdr(u["a"])).status_code == 400

    # Q1: Ollama raises RuntimeError -> answer saved cleanly with score=None (no fabricated score, no 500)
    with patch("app.routes.ai_interview.ollama_service.evaluate_answer", side_effect=RuntimeError("ollama down")):
        r1 = c.post(
            f"/ai-interview/{sid}/submit-answer",
            data={"response_text": "I build backend services using Python and FastAPI.", "question_number": 1},
            headers=hdr(u["a"]),
        )
    assert r1.status_code == 200
    d1 = r1.json()
    assert d1["interview_complete"] is False
    assert d1["behavior_metrics"] is None
    assert d1["evaluation"]["evaluation_available"] is False
    assert d1["evaluation"]["score"] is None
    assert d1["next_question"] == ai_interview.MANDATORY_QUESTIONS[1]["question"]

    # Duplicate Q1 returns 409 Conflict
    dup = c.post(
        f"/ai-interview/{sid}/submit-answer",
        data={"response_text": "Retry Q1", "question_number": 1},
        headers=hdr(u["a"]),
    )
    assert dup.status_code == 409

    # Finish session early with only unavailable AI score -> overall_score is None, no automated hiring/risk signals
    fin = c.post(f"/ai-interview/{sid}/finish", headers=hdr(u["a"]))
    assert fin.status_code == 200
    fdata = fin.json()
    assert fdata["status"] == "completed"
    assert fdata["summary"]["overall_score"] is None
    assert fdata["summary"]["ai_evaluation_available"] is False
    assert fdata["summary"]["human_review_required"] is True

    # Already-completed finish / submit returns 409
    assert c.post(f"/ai-interview/{sid}/finish", headers=hdr(u["a"])).status_code == 409
    assert c.post(f"/ai-interview/{sid}/submit-answer", data={"response_text": "Late", "question_number": 2}, headers=hdr(u["a"])).status_code == 409

    # Legacy monitoring endpoints remain unconditionally 503
    assert c.post(f"/ai-interview/{sid}/warning", data={"warning_type": "tab_switch"}, headers=hdr(u["a"])).status_code == 503
    assert c.post(f"/ai-interview/recruiter/session/{sid}/rerun-decision", headers=hdr(u["rec"])).status_code == 503

    # DB integrity: surveillance/hiring fields NULL, no auto-rejection explanation
    db.expire_all()
    done_sess = db.query(AIInterviewSession).filter(AIInterviewSession.session_id == sid).first()
    done_app = db.query(Application).filter(Application.application_id == a.application_id).first()
    assert done_sess.overall_score is None
    assert done_sess.performance_score is None
    assert done_sess.trust_score is None
    assert done_sess.suspicious_percentage is None
    assert done_sess.risk_level is None
    assert done_sess.hiring_signal is None
    assert done_app.rejection_explanation_json is None

    ans_row = db.query(AIInterviewAnswer).filter(AIInterviewAnswer.session_id == sid, AIInterviewAnswer.question_number == 1).first()
    assert ans_row.audio_filename is None
    assert ans_row.score is None
    assert ans_row.behavior_signal_score is None
    assert ans_row.tab_switch_count == 0
    assert ans_row.copy_paste_events == 0


def test_legitimate_zero_score_preserved_through_completion_and_summary(env):
    c, hdr, u, a = env["client"], env["hdr"], env["users"], env["app"]

    with patch("app.routes.ai_interview.ollama_service.generate_question_pool", return_value=[]):
        sid = c.post("/ai-interview/start", params={"application_id": a.application_id}, headers=hdr(u["a"])).json()["session_id"]

    zero_eval = {
        "evaluation_available": True,
        "score": 0.0,
        "confidence_score": 0.0,
        "skill_match_score": 0.0,
        "clarity_score": 0.0,
        "reasoning_score": 0.0,
        "consistency_score": 0.0,
        "behavioral_risk_flag": False,
        "feedback": "Response did not answer the question.",
        "strength": "",
        "weakness": "Unrelated",
    }
    with patch("app.routes.ai_interview.ollama_service.evaluate_answer", return_value=zero_eval):
        r1 = c.post(
            f"/ai-interview/{sid}/submit-answer",
            data={"response_text": "Completely unrelated answer.", "question_number": 1},
            headers=hdr(u["a"]),
        )
    assert r1.status_code == 200
    assert r1.json()["evaluation"]["score"] == 0.0

    fin = c.post(f"/ai-interview/{sid}/finish", headers=hdr(u["a"]))
    assert fin.status_code == 200
    assert fin.json()["summary"]["overall_score"] == 0.0
    assert fin.json()["summary"]["ai_evaluation_available"] is True

    status = c.get(f"/ai-interview/{sid}/status", headers=hdr(u["a"])).json()
    assert status["overall_score"] == 0.0
    assert status["trust_score"] is None
    assert status["total_warnings"] is None

    summary = c.get(f"/ai-interview/{sid}/summary", headers=hdr(u["a"])).json()
    assert summary["overall_score"] == 0.0
    assert summary["performance_score"] == 0.0
    assert summary["trust_score"] is None
    assert summary["hiring_signal"] is None
    assert summary["answers"][0]["score"] == 0.0
    assert summary["answers"][0]["behavior_metrics"] is None


def test_human_recruiter_decision_writes_audit_log_atomically(env):
    c, db, Session, hdr, u, p, j, a = (
        env["client"], env["db"], env["Session"], env["hdr"], env["users"], env["profiles"], env["job"], env["app"]
    )
    es = ExamSession(application_id=a.application_id, status=ExamStatus.submitted)
    db.add(es)
    db.commit()
    er = ExamResult(exam_id=es.exam_id, score=8, total_questions=10, percentage=80.0, status="pass", shortlisted=True)
    sess = AIInterviewSession(
        application_id=a.application_id,
        applicant_id=p["a"].applicant_id,
        job_id=j.job_id,
        status="completed",
    )
    db.add_all([er, sess])
    db.commit()

    # Successful decision writes AuditLog in the same transaction
    ok = c.post(
        f"/ai-interview/recruiter/session/{sess.session_id}/decision",
        data={"decision": "selected"},
        headers=hdr(u["rec"]),
    )
    assert ok.status_code == 200

    # Duplicate decision rejected (409) without creating a second AuditLog row
    dup = c.post(
        f"/ai-interview/recruiter/session/{sess.session_id}/decision",
        data={"decision": "rejected"},
        headers=hdr(u["rec"]),
    )
    assert dup.status_code == 409

    fresh = Session()
    try:
        logs = fresh.query(AuditLog).filter(AuditLog.application_id == a.application_id).all()
        assert len(logs) == 1
        assert logs[0].decision == "ai_interview_selected"
        assert str(sess.session_id) in (logs[0].reason or "")
        assert fresh.query(Application).filter(Application.application_id == a.application_id).first().recruiter_decision == "selected"
        assert fresh.query(ExamResult).filter(ExamResult.result_id == er.result_id).first().interview_decision == "selected"
    finally:
        fresh.close()

    # Commit failure rollback leaves zero decision and zero AuditLog row
    a2 = Application(applicant_id=p["a"].applicant_id, job_id=j.job_id, ats_score=80.0, eligibility_status=1, recruiter_decision="interview")
    db.add(a2)
    db.commit()
    sess2 = AIInterviewSession(
        application_id=a2.application_id,
        applicant_id=p["a"].applicant_id,
        job_id=j.job_id,
        status="completed",
    )
    db.add(sess2)
    db.commit()

    orig_commit = None
    with patch("sqlalchemy.orm.Session.commit", side_effect=RuntimeError("db write failed")):
        fail = c.post(
            f"/ai-interview/recruiter/session/{sess2.session_id}/decision",
            data={"decision": "rejected"},
            headers=hdr(u["rec"]),
        )
    assert fail.status_code == 500
    del orig_commit

    fresh2 = Session()
    try:
        assert fresh2.query(AIInterviewSession).filter(AIInterviewSession.session_id == sess2.session_id).first().recruiter_decision is None
        assert fresh2.query(AuditLog).filter(AuditLog.application_id == a2.application_id).count() == 0
    finally:
        fresh2.close()


def test_step10b_recruiter_decision_detail_coverage_and_privacy(env):
    """
    Step 10B: GET /ai-interview/recruiter/session/{id}/decision-detail
    exposes evaluation_coverage / evaluation_available honestly (counting 0.0 as evaluated),
    and withholds numeric AI scores, timing/accommodation clues, and surveillance fields.
    """
    c, db, hdr, u, p, j, a = (
        env["client"], env["db"], env["hdr"], env["users"], env["profiles"], env["job"], env["app"]
    )
    sess = AIInterviewSession(
        application_id=a.application_id,
        applicant_id=p["a"].applicant_id,
        job_id=j.job_id,
        status="completed",
        total_questions=2,
        max_questions=2,
        trust_score=12.0,
        risk_level="HIGH",
        hiring_signal="Do Not Hire",
    )
    db.add(sess)
    db.commit()
    db.add_all([
        AIInterviewAnswer(
            session_id=sess.session_id,
            question_number=1,
            question_text="Describe your FastAPI experience.",
            question_type="technical",
            transcript="I built REST APIs.",
            score=0.0,  # legitimate zero IS evaluated
            time_allowed_s=90,
            time_used_s=120,
            time_expired=True,
        ),
        AIInterviewAnswer(
            session_id=sess.session_id,
            question_number=2,
            question_text="How do you debug production issues?",
            question_type="problem_solving",
            transcript="I inspect structured logs.",
            score=None,  # AI unavailable
        ),
    ])
    db.commit()

    resp = c.get(f"/ai-interview/recruiter/session/{sess.session_id}/decision-detail", headers=hdr(u["rec"]))
    assert resp.status_code == 200
    data = resp.json()
    assert data["total_answers"] == 2
    assert data["evaluated_answers"] == 1
    assert data["evaluation_coverage"] == "partial"
    assert data["trust_score"] is None
    assert data["risk_level"] is None
    assert data["hiring_signal"] is None
    assert data["total_warnings"] is None

    ans1, ans2 = data["answers"]
    assert ans1["evaluation_available"] is True
    assert ans2["evaluation_available"] is False
    assert "time_used_s" not in ans1
    assert "time_expired" not in ans1
    assert "time_allowed_s" not in ans1
    assert all(v is None for v in ans1["scores"].values())
