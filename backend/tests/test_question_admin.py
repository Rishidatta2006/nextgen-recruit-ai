"""
Isolated dual-SQLite regression tests for Step 8B-1.2 MCQ question-bank
backend security and functional corrections.

Safety guarantees:
  - Never imports app.main and never connects to MySQL or external services.
  - Uses separate ephemeral SQLite databases for hiring_db and exam_db.
  - NOTE: SQLite ignores FOR UPDATE row locks; live MySQL InnoDB concurrency
    testing is scheduled separately in Step 8C-1.
"""

from datetime import datetime, timedelta, timezone
import os
import secrets
from unittest.mock import patch

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

os.environ["DATABASE_URL"] = "mysql+pymysql://unused:unused@127.0.0.1:1/unused_primary"
os.environ["EXAM_DATABASE_URL"] = "mysql+pymysql://unused:unused@127.0.0.1:1/unused_exam"
os.environ["SECRET_KEY"] = secrets.token_urlsafe(48)
os.environ["ENVIRONMENT"] = "testing"


def _valid_payload(**overrides):
    data = {
        "question_text": "What HTTP status code indicates a resource conflict?",
        "skill_tag": "HTTP",
        "topic": "REST APIs",
        "difficulty_level": "easy",
        "question_type": "MCQ",
        "option_a": "200 OK",
        "option_b": "404 Not Found",
        "option_c": "409 Conflict",
        "option_d": "500 Internal Server Error",
        "correct_answer": "C",
    }
    data.update(overrides)
    return data


@pytest.fixture()
def q_env(tmp_path):
    from app.database import Base, get_db
    from app.exam_database import ExamBase, get_exam_db
    from app.models import (  # noqa: F401
        applicant,
        application,
        exam,
        exam_question,
        job,
        question_bank,
        recruiter,
        user,
    )
    from app.models.user import User
    from app.routes import question_admin as qa_route
    from app.utils import rate_limit
    from app.utils.security import create_access_token, hash_password

    rate_limit._request_log.clear()

    h_engine = create_engine(
        f"sqlite:///{tmp_path / 'hiring.sqlite3'}",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    e_engine = create_engine(
        f"sqlite:///{tmp_path / 'exam.sqlite3'}",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    HSession = sessionmaker(bind=h_engine, autocommit=False, autoflush=False)
    ESession = sessionmaker(bind=e_engine, autocommit=False, autoflush=False)
    Base.metadata.create_all(bind=h_engine)
    ExamBase.metadata.create_all(bind=e_engine)
    h_db = HSession()
    e_db = ESession()

    def override_get_db():
        try:
            yield h_db
        finally:
            pass

    def override_get_exam_db():
        try:
            yield e_db
        finally:
            pass

    app = FastAPI()
    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_exam_db] = override_get_exam_db
    app.include_router(qa_route.router)

    pw_hash = hash_password("SynthQPass123")
    u_admin = User(name="Admin Q", email="adminq@example.com", password=pw_hash, role="superadmin")
    u_rec = User(name="Rec Q", email="recq@example.com", password=pw_hash, role="recruiter")
    u_app = User(name="App Q", email="appq@example.com", password=pw_hash, role="applicant")
    h_db.add_all([u_admin, u_rec, u_app])
    h_db.commit()

    def hdr(u_obj, role=None):
        return {
            "Authorization": f"Bearer {create_access_token({'user_id': u_obj.user_id, 'role': role or u_obj.role})}"
        }

    def hdr_expired(u_obj):
        from jose import jwt
        from app.utils.security import ALGORITHM, SECRET_KEY
        exp = datetime.now(timezone.utc) - timedelta(minutes=5)
        tok = jwt.encode(
            {"user_id": u_obj.user_id, "role": u_obj.role, "exp": exp},
            SECRET_KEY,
            algorithm=ALGORITHM,
        )
        return {"Authorization": f"Bearer {tok}"}

    client = TestClient(app)
    try:
        yield {
            "client": client,
            "h_db": h_db,
            "e_db": e_db,
            "hdr": hdr,
            "hdr_expired": hdr_expired,
            "users": {"admin": u_admin, "rec": u_rec, "app": u_app},
            "pw_hash": pw_hash,
        }
    finally:
        rate_limit._request_log.clear()
        h_db.close()
        e_db.close()
        h_engine.dispose()
        e_engine.dispose()


def test_question_admin_auth_matrix_and_no_enumeration(q_env):
    from app.models.question_bank import QuestionBank
    from app.models.user import User

    c, h_db, e_db, hdr, hdr_expired, u = (
        q_env["client"], q_env["h_db"], q_env["e_db"], q_env["hdr"], q_env["hdr_expired"], q_env["users"]
    )

    q = QuestionBank(**_valid_payload(), validation_status="pending", created_by=u["admin"].user_id)
    e_db.add(q)
    e_db.commit()

    # Missing, invalid, expired JWT rejected across all 4 endpoints
    for method, path, body in (
        ("POST", "/admin/questions", _valid_payload()),
        ("GET", "/admin/questions", None),
        ("PUT", f"/admin/questions/{q.question_id}/approve", None),
        ("DELETE", f"/admin/questions/{q.question_id}", None),
    ):
        kw = {"json": body} if body is not None else {}
        assert c.request(method, path, **kw).status_code in (401, 403)
        assert c.request(method, path, headers={"Authorization": "Bearer invalid"}, **kw).status_code == 401
        assert c.request(method, path, headers=hdr_expired(u["admin"]), **kw).status_code == 401
        assert c.request(method, path, headers=hdr(u["app"]), **kw).status_code == 403
        # Spoofed JWT superadmin claim cannot override DB role='applicant'
        assert c.request(method, path, headers=hdr(u["app"], role="superadmin"), **kw).status_code == 403

    # Recruiter can ONLY POST pending questions; denied GET/approve/DELETE (even on non-existent IDs)
    assert c.get("/admin/questions", headers=hdr(u["rec"])).status_code == 403
    assert c.put(f"/admin/questions/{q.question_id}/approve", headers=hdr(u["rec"])).status_code == 403
    assert c.put("/admin/questions/99999/approve", headers=hdr(u["rec"])).status_code == 403
    assert c.delete(f"/admin/questions/{q.question_id}", headers=hdr(u["rec"])).status_code == 403
    assert c.delete("/admin/questions/99999", headers=hdr(u["rec"])).status_code == 403
    assert c.get("/admin/questions", headers=hdr(u["rec"], role="superadmin")).status_code == 403

    # Deleted superadmin rejected with 401
    deleted_admin = User(name="Gone", email="gone@example.com", password=q_env["pw_hash"], role="superadmin")
    h_db.add(deleted_admin)
    h_db.commit()
    gone_hdr = hdr(deleted_admin)
    h_db.delete(deleted_admin)
    h_db.commit()
    assert c.get("/admin/questions", headers=gone_hdr).status_code == 401


def test_question_create_validation_bounds_and_server_controlled_fields(q_env):
    from app.models.question_bank import QuestionBank
    from app.schemas.question_schema import (
        MAX_OPTION_LENGTH,
        MAX_QUESTION_TEXT_LENGTH,
        MAX_SKILL_TAG_LENGTH,
        MAX_TOPIC_LENGTH,
    )

    c, e_db, hdr, u = q_env["client"], q_env["e_db"], q_env["hdr"], q_env["users"]

    # Valid creation by recruiter AND superadmin always starts pending with server-assigned created_by
    r_rec = c.post(
        "/admin/questions",
        json=_valid_payload(difficulty_level="Medium", correct_answer="b", topic="  Web  "),
        headers=hdr(u["rec"]),
    )
    assert r_rec.status_code == 200
    d_rec = r_rec.json()
    assert d_rec["validation_status"] == "pending"
    assert d_rec["created_by"] == u["rec"].user_id
    assert d_rec["difficulty_level"] == "medium"
    assert d_rec["correct_answer"] == "B"
    assert d_rec["topic"] == "Web"
    assert d_rec["created_at"] is not None

    r_adm = c.post("/admin/questions", json=_valid_payload(topic="   "), headers=hdr(u["admin"]))
    assert r_adm.status_code == 200
    d_adm = r_adm.json()
    assert d_adm["validation_status"] == "pending"
    assert d_adm["created_by"] == u["admin"].user_id
    assert d_adm["topic"] is None

    # Exact boundary lengths accepted
    r_bnd = c.post(
        "/admin/questions",
        json=_valid_payload(
            question_text="Q" * MAX_QUESTION_TEXT_LENGTH,
            skill_tag="S" * MAX_SKILL_TAG_LENGTH,
            topic="T" * MAX_TOPIC_LENGTH,
            option_a="A" * MAX_OPTION_LENGTH,
            option_b="B" * MAX_OPTION_LENGTH,
            option_c="C" * MAX_OPTION_LENGTH,
            option_d="D" * MAX_OPTION_LENGTH,
        ),
        headers=hdr(u["admin"]),
    )
    assert r_bnd.status_code == 200
    count_before_invalid = e_db.query(QuestionBank).count()
    assert count_before_invalid == 3

    # Server-controlled & unknown extra fields rejected (422)
    for bad_extra in (
        {"question_id": 999},
        {"created_by": u["admin"].user_id},
        {"validation_status": "approved"},
        {"created_at": "2020-01-01T00:00:00"},
        {"unexpected_field": "x"},
    ):
        assert c.post("/admin/questions", json={**_valid_payload(), **bad_extra}, headers=hdr(u["rec"])).status_code == 422

    # Invalid field values, types, duplicates, and oversize rejected (422)
    invalid_cases = [
        {"question_text": ""},
        {"question_text": "   \t\n  "},
        {"question_text": "Q" * (MAX_QUESTION_TEXT_LENGTH + 1)},
        {"question_text": 123},
        {"skill_tag": ""},
        {"skill_tag": "   "},
        {"skill_tag": "S" * (MAX_SKILL_TAG_LENGTH + 1)},
        {"topic": "T" * (MAX_TOPIC_LENGTH + 1)},
        {"topic": 42},
        {"difficulty_level": "expert"},
        {"question_type": "coding"},
        {"option_a": ""},
        {"option_b": "   "},
        {"option_c": None},
        {"option_d": "D" * (MAX_OPTION_LENGTH + 1)},
        {"option_b": "  200 ok  "},  # duplicate of option_a after trim/casefold
        {"correct_answer": "E"},
        {"correct_answer": "0"},
        {"correct_answer": "409 Conflict"},
        {"correct_answer": None},
    ]
    for patch_data in invalid_cases:
        resp = c.post("/admin/questions", json=_valid_payload(**patch_data), headers=hdr(u["admin"]))
        assert resp.status_code == 422, patch_data

    # Missing required option_d key
    missing_opt = _valid_payload()
    del missing_opt["option_d"]
    assert c.post("/admin/questions", json=missing_opt, headers=hdr(u["admin"])).status_code == 422

    # Confirm zero invalid rows persisted
    assert e_db.query(QuestionBank).count() == count_before_invalid


def test_question_create_rollback_and_sanitized_logging(q_env, caplog):
    from app.models.question_bank import QuestionBank

    c, e_db, hdr, u = q_env["client"], q_env["e_db"], q_env["hdr"], q_env["users"]
    secret_text = "ULTRA_SECRET_QUESTION_BODY_8B12"
    with patch.object(e_db, "commit", side_effect=RuntimeError("RAW_SQL_FAILURE")):
        resp = c.post(
            "/admin/questions",
            json=_valid_payload(question_text=secret_text),
            headers=hdr(u["admin"]),
        )
    assert resp.status_code == 500
    assert "RAW_SQL_FAILURE" not in resp.json()["detail"]
    assert secret_text not in resp.json()["detail"]
    assert secret_text not in caplog.text
    assert e_db.query(QuestionBank).count() == 0


def test_question_listing_approval_legacy_guard_and_disabled_delete(q_env):
    from app.models.applicant import ApplicantProfile
    from app.models.application import Application
    from app.models.exam import ExamSession, ExamStatus
    from app.models.exam_question import ExamQuestion
    from app.models.job import Job
    from app.models.question_bank import QuestionBank
    from app.models.recruiter import RecruiterProfile
    from app.schemas.exam_schema import QuestionForExam

    c, h_db, e_db, hdr, u = q_env["client"], q_env["h_db"], q_env["e_db"], q_env["hdr"], q_env["users"]
    adm_hdr = hdr(u["admin"])

    q_valid = QuestionBank(**_valid_payload(), validation_status="pending", created_by=u["rec"].user_id)
    q_legacy_bad = QuestionBank(
        question_text="Legacy coding question",
        skill_tag="Python",
        topic=None,
        difficulty_level="easy",
        question_type="coding",
        option_a=None,
        option_b=None,
        option_c=None,
        option_d=None,
        correct_answer=None,
        validation_status="pending",
        created_by=None,
    )
    q_legacy_dup = QuestionBank(
        question_text="Legacy dup opts",
        skill_tag="SQL",
        difficulty_level="medium",
        question_type="MCQ",
        option_a="Same",
        option_b="same",
        option_c="Other",
        option_d="Fourth",
        correct_answer="A",
        validation_status="pending",
        created_by=None,
    )
    e_db.add_all([q_valid, q_legacy_bad, q_legacy_dup])
    e_db.commit()

    # Listing returns ALL rows deterministically (including legacy invalid records) without user secrets
    listed = c.get("/admin/questions", headers=adm_hdr).json()
    assert [x["question_id"] for x in listed] == [q_valid.question_id, q_legacy_bad.question_id, q_legacy_dup.question_id]
    assert listed[0]["correct_answer"] == "C"
    assert listed[1]["question_type"] == "coding"
    for item in listed:
        for forbidden in ("password", "password_hash", "token", "jwt"):
            assert forbidden not in item

    # Applicant-facing exam schema MUST exclude correct_answer & validation_status
    for forbidden_field in ("correct_answer", "validation_status", "created_by"):
        assert forbidden_field not in QuestionForExam.model_fields

    # Invalid IDs rejected (422); missing returns 404
    assert c.put("/admin/questions/0/approve", headers=adm_hdr).status_code == 422
    assert c.put("/admin/questions/99999/approve", headers=adm_hdr).status_code == 404
    assert c.delete("/admin/questions/99999", headers=adm_hdr).status_code == 404

    # Invalid legacy pending records CANNOT be approved (409)
    assert c.put(f"/admin/questions/{q_legacy_bad.question_id}/approve", headers=adm_hdr).status_code == 409
    assert c.put(f"/admin/questions/{q_legacy_dup.question_id}/approve", headers=adm_hdr).status_code == 409
    e_db.refresh(q_legacy_bad)
    e_db.refresh(q_legacy_dup)
    assert q_legacy_bad.validation_status.value == "pending"
    assert q_legacy_dup.validation_status.value == "pending"

    # Valid pending question approves without post-commit refresh
    with patch.object(e_db, "refresh", wraps=e_db.refresh) as refresh_spy:
        r_ok = c.put(f"/admin/questions/{q_valid.question_id}/approve", headers=adm_hdr)
        assert r_ok.status_code == 200
        assert r_ok.json()["validation_status"] == "approved"
        refresh_spy.assert_not_called()

    # Repeated approval returns 409
    assert c.put(f"/admin/questions/{q_valid.question_id}/approve", headers=adm_hdr).status_code == 409

    # Create active/historical exam reference in hiring_db
    rp = RecruiterProfile(user_id=u["rec"].user_id, company_name="Ref Co", company_email="r@ref.com", verification_status=1)
    ap = ApplicantProfile(user_id=u["app"].user_id, skills="HTTP")
    h_db.add_all([rp, ap])
    h_db.commit()
    job = Job(recruiter_id=rp.recruiter_id, title="Ref Job", status=1)
    h_db.add(job)
    h_db.commit()
    app_row = Application(applicant_id=ap.applicant_id, job_id=job.job_id, ats_score=80.0, eligibility_status=1)
    h_db.add(app_row)
    h_db.commit()
    es = ExamSession(application_id=app_row.application_id, status=ExamStatus.in_progress)
    h_db.add(es)
    h_db.commit()
    eq = ExamQuestion(exam_id=es.exam_id, question_id=q_valid.question_id)
    h_db.add(eq)
    h_db.commit()

    # Hard delete disabled (409) for ALL existing rows: unreferenced pending, approved, AND referenced
    for target_id in (q_legacy_bad.question_id, q_legacy_dup.question_id, q_valid.question_id):
        r_del = c.delete(f"/admin/questions/{target_id}", headers=adm_hdr)
        assert r_del.status_code == 409
        assert "disabled" in r_del.json()["detail"].lower()

    assert e_db.query(QuestionBank).count() == 3
    assert h_db.query(ExamQuestion).filter(ExamQuestion.question_id == q_valid.question_id).count() == 1


def test_recruiter_question_submission_rate_limit(q_env):
    from app.routes.question_admin import RECRUITER_QUESTION_SUBMIT_LIMIT

    c, hdr, u = q_env["client"], q_env["hdr"], q_env["users"]
    rec_hdr = hdr(u["rec"])
    for idx in range(RECRUITER_QUESTION_SUBMIT_LIMIT):
        r = c.post(
            "/admin/questions",
            json=_valid_payload(question_text=f"Rate limit MCQ question #{idx}?"),
            headers=rec_hdr,
        )
        assert r.status_code == 200
    r_blocked = c.post(
        "/admin/questions",
        json=_valid_payload(question_text="One too many questions"),
        headers=rec_hdr,
    )
    assert r_blocked.status_code == 429
    assert "Retry-After" in r_blocked.headers
