"""
Targeted isolated regression tests for Step 9B-1.2:
  - Strict MCQ-only, approved, valid question selection across all tiers
  - Escaped SQL LIKE wildcards in skill-tag matching
  - No duplicate assignments and honest HTTP 503 when pool is insufficient
  - Atomic single-transaction exam start (rollback leaves zero orphan session)
  - Strict A–D answer validation, duplicate & unassigned question rejection
  - Missing/malformed assigned question returns HTTP 503 without grading
  - Legitimate zero score for genuinely unanswered valid questions
  - Removal of automatic shortlisting and automatic rejection explanations
  - Ownership, closed/blocked session, and default-disabled flag protections

Uses synthetic fixtures and isolated in-memory SQLite databases only.
Never contacts MySQL, Ollama, Judge0, or any external service.
"""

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

from app.config import assessment_config  # noqa: E402
from app.database import Base, get_db  # noqa: E402
from app.exam_database import ExamBase, get_exam_db  # noqa: E402
from app.models.applicant import ApplicantProfile  # noqa: E402
from app.models.application import Application  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.exam import ExamSession, ExamStatus  # noqa: E402
from app.models.exam_question import ExamQuestion  # noqa: E402
from app.models.job import Job  # noqa: E402
from app.models.notification import Notification  # noqa: E402
from app.models.question_bank import (  # noqa: E402
    DifficultyLevel,
    QuestionBank,
    QuestionType,
    ValidationStatus,
)
from app.models.recruiter import RecruiterProfile  # noqa: E402
from app.models.result import ExamResult  # noqa: E402
from app.models.user import User  # noqa: E402
from app.routes import exam  # noqa: E402
from app.services.exam_service import TOTAL_EXAM_QUESTIONS, get_questions_for_exam  # noqa: E402
from app.utils.security import create_access_token, hash_password  # noqa: E402


def _add_valid_mcq(
    exam_db,
    idx: int,
    skill_tag: str = "Python",
    diff: DifficultyLevel = DifficultyLevel.medium,
    correct: str = "B",
    status: ValidationStatus = ValidationStatus.approved,
) -> QuestionBank:
    q = QuestionBank(
        question_text=f"MCQ question #{idx}?",
        skill_tag=skill_tag,
        difficulty_level=diff,
        question_type=QuestionType.MCQ,
        option_a="Option A",
        option_b="Option B",
        option_c="Option C",
        option_d="Option D",
        correct_answer=correct,
        validation_status=status,
    )
    exam_db.add(q)
    exam_db.commit()
    exam_db.refresh(q)
    return q


def _seed_standard_pool(exam_db, skill_tag: str = "Python") -> list[QuestionBank]:
    qs = []
    diffs = (
        [DifficultyLevel.easy] * 2
        + [DifficultyLevel.medium] * 4
        + [DifficultyLevel.hard] * 2
    )
    for i, d in enumerate(diffs, start=1):
        qs.append(_add_valid_mcq(exam_db, i, skill_tag=skill_tag, diff=d, correct="B"))
    return qs


@pytest.fixture()
def mcq_env(monkeypatch):
    monkeypatch.delenv(assessment_config.ENV_MCQ_ENABLED, raising=False)

    h_engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    e_engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    HSession = sessionmaker(bind=h_engine)
    ESession = sessionmaker(bind=e_engine)
    Base.metadata.create_all(bind=h_engine)
    ExamBase.metadata.create_all(bind=e_engine)

    db = HSession()
    exam_db = ESession()

    pw = hash_password("TestPass123!")
    app_a = User(name="App A", email="appa@mcq.local", password=pw, role="applicant")
    app_b = User(name="App B", email="appb@mcq.local", password=pw, role="applicant")
    rec = User(name="Rec", email="rec@mcq.local", password=pw, role="recruiter")
    db.add_all([app_a, app_b, rec])
    db.commit()

    ap_a = ApplicantProfile(user_id=app_a.user_id, education="BS", skills="Python", experience="2y")
    ap_b = ApplicantProfile(user_id=app_b.user_id, education="BS", skills="Java", experience="3y")
    rp = RecruiterProfile(user_id=rec.user_id, company_name="MCQ Co", company_email="rec@mcq.local", verification_status=1)
    db.add_all([ap_a, ap_b, rp])
    db.commit()

    job = Job(recruiter_id=rp.recruiter_id, title="Backend Engineer", description="APIs", required_skills="Python", status=1)
    db.add(job)
    db.commit()

    application_a = Application(
        applicant_id=ap_a.applicant_id,
        job_id=job.job_id,
        ats_score=90.0,
        eligibility_status=1,
        recruiter_decision=None,
    )
    db.add(application_a)
    db.commit()

    app = FastAPI()
    app.include_router(exam.router)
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
        "users": {"app_a": app_a, "app_b": app_b, "rec": rec},
        "job": job,
        "application_a": application_a,
    }

    h_engine.dispose()
    e_engine.dispose()


def test_question_selection_strict_mcq_escaped_wildcards_dedup_and_insufficient_pool(mcq_env, monkeypatch):
    monkeypatch.setenv(assessment_config.ENV_MCQ_ENABLED, "true")
    c, db, exam_db, hdr, u, app_a = (
        mcq_env["client"], mcq_env["db"], mcq_env["exam_db"],
        mcq_env["hdr"], mcq_env["users"], mcq_env["application_a"],
    )

    # Seed non-MCQ, pending, and malformed approved rows — NONE may ever be selected!
    exam_db.add_all([
        QuestionBank(
            question_text="Coding prompt",
            skill_tag="Python",
            difficulty_level=DifficultyLevel.easy,
            question_type=QuestionType.coding,
            option_a="A", option_b="B", option_c="C", option_d="D",
            correct_answer="A",
            validation_status=ValidationStatus.approved,
        ),
        QuestionBank(
            question_text="Malformed duplicate options",
            skill_tag="Python",
            difficulty_level=DifficultyLevel.medium,
            question_type=QuestionType.MCQ,
            option_a="Same", option_b="same", option_c="C", option_d="D",
            correct_answer="A",
            validation_status=ValidationStatus.approved,
        ),
        QuestionBank(
            question_text="Pending MCQ",
            skill_tag="Python",
            difficulty_level=DifficultyLevel.hard,
            question_type=QuestionType.MCQ,
            option_a="A", option_b="B", option_c="C", option_d="D",
            correct_answer="B",
            validation_status=ValidationStatus.pending,
        ),
    ])
    exam_db.commit()

    # Wildcard escaping: skill_tag "Python" must NOT be matched by "Py%on" or "Py_hon"
    assert get_questions_for_exam(["Py%on"], exam_db, job_title="Unrelated") == []
    assert get_questions_for_exam(["Py_hon"], exam_db, job_title="Unrelated") == []

    # Insufficient pool -> POST /exam/start returns 503 with ZERO ExamSession / ExamQuestion created
    r_insuff = c.post(f"/exam/start/{app_a.application_id}", headers=hdr(u["app_a"]))
    assert r_insuff.status_code == 503
    assert db.query(ExamSession).count() == 0
    assert db.query(ExamQuestion).count() == 0

    # Add 7 valid MCQs (still < 8) -> still returns [] and 503!
    qs = _seed_standard_pool(exam_db, skill_tag="Python")
    exam_db.delete(qs[-1])
    exam_db.commit()
    assert get_questions_for_exam(["Python"], exam_db, job_title="Backend Engineer") == []
    assert c.post(f"/exam/start/{app_a.application_id}", headers=hdr(u["app_a"])).status_code == 503

    # Add 8th valid MCQ with literal '%' and '_' tags to verify wildcard escaping + dedup
    _add_valid_mcq(exam_db, 8, skill_tag="Py%th_n", diff=DifficultyLevel.hard, correct="C")
    selected = get_questions_for_exam(["Python"], exam_db, job_title="Backend Engineer")
    assert len(selected) == TOTAL_EXAM_QUESTIONS
    assert len({q.question_id for q in selected}) == TOTAL_EXAM_QUESTIONS
    assert all(q.question_type == QuestionType.MCQ and q.validation_status == ValidationStatus.approved for q in selected)

    # Verify wildcard query does NOT accidentally match "Python" during Tier 1
    from app.services.exam_service import _fetch_by_difficulty_and_tags
    matched_literal = _fetch_by_difficulty_and_tags(exam_db, ["Py%th_n"], DifficultyLevel.hard)
    assert [q.skill_tag for q in matched_literal] == ["Py%th_n"]
    matched_miss = _fetch_by_difficulty_and_tags(exam_db, ["Py_hon"], DifficultyLevel.hard)
    assert matched_miss == []


def test_atomic_exam_start_rollback_duplicate_and_guards(mcq_env, monkeypatch):
    monkeypatch.setenv(assessment_config.ENV_MCQ_ENABLED, "true")
    c, db, exam_db, HSession, hdr, u, app_a = (
        mcq_env["client"], mcq_env["db"], mcq_env["exam_db"],
        mcq_env["HSession"], mcq_env["hdr"], mcq_env["users"], mcq_env["application_a"],
    )
    _seed_standard_pool(exam_db, skill_tag="Python")

    # Cross-user denied before touching session
    assert c.post(f"/exam/start/{app_a.application_id}", headers=hdr(u["app_b"])).status_code == 403

    # Commit failure during start rolls back BOTH ExamSession AND ExamQuestion rows!
    with patch.object(db, "commit", side_effect=RuntimeError("START_COMMIT_FAIL")):
        r_fail = c.post(f"/exam/start/{app_a.application_id}", headers=hdr(u["app_a"]))
    assert r_fail.status_code == 500
    assert "START_COMMIT_FAIL" not in r_fail.text

    fresh = HSession()
    try:
        assert fresh.query(ExamSession).count() == 0
        assert fresh.query(ExamQuestion).count() == 0
    finally:
        fresh.close()

    # Successful start creates session + 8 unique assignments atomically
    r_ok = c.post(f"/exam/start/{app_a.application_id}", headers=hdr(u["app_a"]))
    assert r_ok.status_code == 200
    body = r_ok.json()
    assert body["total_questions"] == TOTAL_EXAM_QUESTIONS
    assert len({q["question_id"] for q in body["questions"]}) == TOTAL_EXAM_QUESTIONS
    assert all("correct_answer" not in q for q in body["questions"])

    # Duplicate start attempt blocked with 409
    assert c.post(f"/exam/start/{app_a.application_id}", headers=hdr(u["app_a"])).status_code == 409


def test_answer_validation_missing_malformed_questions_and_no_auto_decisions(mcq_env, monkeypatch):
    monkeypatch.setenv(assessment_config.ENV_MCQ_ENABLED, "true")
    c, db, exam_db, hdr, u, app_a = (
        mcq_env["client"], mcq_env["db"], mcq_env["exam_db"],
        mcq_env["hdr"], mcq_env["users"], mcq_env["application_a"],
    )
    qs = _seed_standard_pool(exam_db, skill_tag="Python")

    # Start exam cleanly
    start_body = c.post(f"/exam/start/{app_a.application_id}", headers=hdr(u["app_a"])).json()
    exam_id = start_body["exam_id"]
    assigned_qids = [q["question_id"] for q in start_body["questions"]]

    # Invalid answer values rejected (422)
    for bad_ans in ("E", "", "AB", 1, True):
        r_bad = c.post(
            f"/exam/submit/{exam_id}",
            json={"answers": [{"question_id": assigned_qids[0], "answer": bad_ans}]},
            headers=hdr(u["app_a"]),
        )
        assert r_bad.status_code == 422, f"expected 422 for answer={bad_ans!r}"

    # Duplicate question_id in payload rejected (422)
    r_dup = c.post(
        f"/exam/submit/{exam_id}",
        json={
            "answers": [
                {"question_id": assigned_qids[0], "answer": "B"},
                {"question_id": assigned_qids[0], "answer": "A"},
            ]
        },
        headers=hdr(u["app_a"]),
    )
    assert r_dup.status_code == 422

    # Unassigned question_id rejected (400) without mutating session
    r_unassigned = c.post(
        f"/exam/submit/{exam_id}",
        json={"answers": [{"question_id": 999999, "answer": "B"}]},
        headers=hdr(u["app_a"]),
    )
    assert r_unassigned.status_code == 400
    assert db.query(ExamResult).count() == 0
    assert db.query(ExamSession).filter_by(exam_id=exam_id).first().status == ExamStatus.in_progress

    # Corrupt an assigned question (invalid correct_answer) -> 503 on BOTH resume AND submit, zero writes!
    target_q = exam_db.query(QuestionBank).filter_by(question_id=assigned_qids[0]).first()
    orig_ans = target_q.correct_answer
    target_q.correct_answer = "Z"
    exam_db.commit()

    assert c.get(f"/exam/session/{app_a.application_id}", headers=hdr(u["app_a"])).status_code == 503
    r_corrupt = c.post(
        f"/exam/submit/{exam_id}",
        json={"answers": [{"question_id": qid, "answer": "B"} for qid in assigned_qids]},
        headers=hdr(u["app_a"]),
    )
    assert r_corrupt.status_code == 503
    assert db.query(ExamResult).count() == 0
    assert db.query(ExamSession).filter_by(exam_id=exam_id).first().status == ExamStatus.in_progress

    # Restore valid answer, then delete an assigned row -> 503 on BOTH resume AND submit, zero writes!
    target_q.correct_answer = orig_ans
    exam_db.commit()
    deleted_eq_qid = assigned_qids[1]
    deleted_q = exam_db.query(QuestionBank).filter_by(question_id=deleted_eq_qid).first()
    saved_snapshot = {
        "question_text": deleted_q.question_text,
        "skill_tag": deleted_q.skill_tag,
        "difficulty_level": deleted_q.difficulty_level,
        "question_type": deleted_q.question_type,
        "option_a": deleted_q.option_a,
        "option_b": deleted_q.option_b,
        "option_c": deleted_q.option_c,
        "option_d": deleted_q.option_d,
        "correct_answer": deleted_q.correct_answer,
        "validation_status": deleted_q.validation_status,
    }
    exam_db.delete(deleted_q)
    exam_db.commit()

    assert c.get(f"/exam/session/{app_a.application_id}", headers=hdr(u["app_a"])).status_code == 503
    assert c.post(
        f"/exam/submit/{exam_id}",
        json={"answers": [{"question_id": assigned_qids[0], "answer": "B"}]},
        headers=hdr(u["app_a"]),
    ).status_code == 503
    assert db.query(ExamResult).count() == 0

    # Restore row cleanly and submit perfect 100% answers -> MUST NOT auto-shortlist!
    restored = QuestionBank(question_id=deleted_eq_qid, **saved_snapshot)
    exam_db.add(restored)
    exam_db.commit()

    r_pass = c.post(
        f"/exam/submit/{exam_id}",
        json={"answers": [{"question_id": qid, "answer": "b"} for qid in assigned_qids]},
        headers=hdr(u["app_a"]),
    )
    assert r_pass.status_code == 200
    body_pass = r_pass.json()
    assert body_pass["score"] == 8
    assert body_pass["percentage"] == 100.0
    assert body_pass["status"] == "pass"
    assert body_pass["shortlisted"] is False

    er = db.query(ExamResult).filter_by(exam_id=exam_id).first()
    assert er.shortlisted is False
    db.refresh(app_a)
    assert app_a.recruiter_decision is None
    assert app_a.rejection_explanation_json is None

    aud = db.query(AuditLog).filter_by(application_id=app_a.application_id).all()
    assert len(aud) == 1 and aud[0].decision == "exam_submitted"
    notif = db.query(Notification).filter_by(user_id=u["app_a"].user_id).first()
    assert "shortlisted" not in notif.message.lower()
    assert "rejected" not in notif.message.lower()

    # Duplicate submit after completion blocked with 400
    assert c.post(
        f"/exam/submit/{exam_id}",
        json={"answers": [{"question_id": qid, "answer": "B"} for qid in assigned_qids]},
        headers=hdr(u["app_a"]),
    ).status_code == 400


def test_legitimate_zero_score_without_auto_rejection_or_explanation(mcq_env, monkeypatch):
    monkeypatch.setenv(assessment_config.ENV_MCQ_ENABLED, "true")
    c, db, exam_db, hdr, u, job = (
        mcq_env["client"], mcq_env["db"], mcq_env["exam_db"],
        mcq_env["hdr"], mcq_env["users"], mcq_env["job"],
    )
    _seed_standard_pool(exam_db, skill_tag="Python")

    # Separate application with unanswered submission -> legitimate 0.0%, NO auto-rejection explanation!
    ap_a = db.query(ApplicantProfile).filter_by(user_id=u["app_a"].user_id).first()
    app_zero = Application(applicant_id=ap_a.applicant_id, job_id=job.job_id, ats_score=80.0, eligibility_status=1)
    db.add(app_zero)
    db.commit()

    start_body = c.post(f"/exam/start/{app_zero.application_id}", headers=hdr(u["app_a"])).json()
    exam_id = start_body["exam_id"]

    with patch("app.services.rejection_explanation_service.generate_rejection_explanation", side_effect=AssertionError("Must NOT be called!")):
        r_zero = c.post(f"/exam/submit/{exam_id}", json={"answers": []}, headers=hdr(u["app_a"]))

    assert r_zero.status_code == 200
    assert r_zero.json()["score"] == 0
    assert r_zero.json()["percentage"] == 0.0
    assert r_zero.json()["status"] == "fail"
    assert r_zero.json()["shortlisted"] is False

    eqs = db.query(ExamQuestion).filter_by(exam_id=exam_id).all()
    assert len(eqs) == TOTAL_EXAM_QUESTIONS
    assert all(eq.candidate_answer is None and eq.is_correct is False for eq in eqs)
    db.refresh(app_zero)
    assert app_zero.recruiter_decision is None
    assert app_zero.rejection_explanation_json is None
