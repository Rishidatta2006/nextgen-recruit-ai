"""
Isolated SQLite regression tests for Step 7B-1 recruiter backend corrections.

Covers:
  - GET /recruiter/dashboard without profile (HTTP 200, has_profile=False),
    zero/populated mutually exclusive stage_counts and job_status_counts,
    and overlapping historical milestone semantics.
  - RecruiterProfileCreate/Update validation, explicit null vs omitted handling,
    material-change verification reset (approved/rejected -> pending),
    size-only and no-op preservation, and admin approval/rejection rollback.
  - POST /jobs/ verification gate, schema/enum/length validation, and deadline
    checks (past rejected, today allowed, invalid rejected).
  - GET /recruiter/jobs qualified_applicants parity with filter=qualified and
    ats_passed_applicants parity with filter=all_passed.
  - GET /recruiter/applicants/{job_id} genuine 0.0 score preservation, canonical
    final decision, deterministic coding submission selection matching user_id,
    and backend-boundary privacy withholding.
  - POST /recruiter/decision/{application_id} strict first-writer-wins
    semantics, duplicate/overwrite/active/completed/terminal 409 guards,
    cancelled-interview eligibility, and atomic rollback (0 audit/notif).
  - Canonical and legacy interview schedule/result/reschedule parity,
    post-commit-only notifications, deterministic GET /interview/applicant/{id}
    and GET /recruiter/interviews ordering, and applicant-facing parity.

NOTE: These tests run on isolated in-memory/temp SQLite. SQLite does not
enforce row-level FOR UPDATE locking; real MySQL 8 InnoDB concurrency
verification is performed separately in Step 7C.
"""

from datetime import date, datetime, timedelta, timezone
import os
from unittest.mock import patch

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")
os.environ.setdefault("EXAM_DATABASE_URL", "sqlite:///:memory:")
os.environ.setdefault("SECRET_KEY", "synthetic-recruiter-portal-test-secret-0123456789")


@pytest.fixture()
def recruiter_env(tmp_path):
    from app.database import Base, get_db
    from app.models import (  # noqa: F401
        ai_interview_session,
        applicant,
        application,
        audit_log,
        coding_submission,
        exam,
        interview,
        job,
        notification,
        recruiter,
        result,
        user,
    )
    from app.models.applicant import ApplicantProfile
    from app.models.recruiter import RecruiterProfile
    from app.models.user import User
    from app.routes import (
        admin as admin_route,
        applicant as applicant_route,
        dashboard as dashboard_route,
        interview as interview_route,
        job as job_route,
        recruiter as recruiter_route,
    )
    from app.utils.security import create_access_token, hash_password

    db_path = tmp_path / "recruiter_portal.sqlite3"
    engine = create_engine(
        f"sqlite:///{db_path}",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Session = sessionmaker(bind=engine, autocommit=False, autoflush=False)
    Base.metadata.create_all(bind=engine)
    db = Session()

    def override_get_db():
        try:
            yield db
        finally:
            pass

    app = FastAPI()
    app.dependency_overrides[get_db] = override_get_db
    app.include_router(admin_route.router)
    app.include_router(applicant_route.router)
    app.include_router(dashboard_route.router)
    app.include_router(interview_route.router)
    app.include_router(job_route.router)
    app.include_router(recruiter_route.router)

    pw_hash = hash_password("TestPass123")
    u_rec = User(name="Rec A", email="reca@example.test", password=pw_hash, role="recruiter")
    u_rec_new = User(name="Rec New", email="recnew@example.test", password=pw_hash, role="recruiter")
    u_rec_other = User(name="Rec B", email="recb@example.test", password=pw_hash, role="recruiter")
    u_app1 = User(name="App One", email="app1@example.test", password=pw_hash, role="applicant")
    u_app2 = User(name="App Two", email="app2@example.test", password=pw_hash, role="applicant")
    u_admin = User(name="Admin", email="admin@example.test", password=pw_hash, role="superadmin")
    db.add_all([u_rec, u_rec_new, u_rec_other, u_app1, u_app2, u_admin])
    db.commit()

    rp_rec = RecruiterProfile(
        user_id=u_rec.user_id,
        company_name="Acme Corp",
        company_email="hr@acme.example",
        company_size="11-50",
        verification_status=1,
    )
    rp_other = RecruiterProfile(
        user_id=u_rec_other.user_id,
        company_name="Other Inc",
        company_email="hr@other.example",
        company_size="51-200",
        verification_status=1,
    )
    ap1 = ApplicantProfile(
        user_id=u_app1.user_id,
        education="B.Tech CS",
        skills="Python, SQL",
        experience="2 years",
        resume_path="/private/server/storage/resumes/synthetic_app1.pdf",
    )
    ap2 = ApplicantProfile(
        user_id=u_app2.user_id,
        education="M.S. CS",
        skills="React, TypeScript",
        experience="3 years",
        resume_path=None,
    )
    db.add_all([rp_rec, rp_other, ap1, ap2])
    db.commit()

    def hdr(u: User) -> dict[str, str]:
        token = create_access_token({"user_id": u.user_id, "role": u.role})
        return {"Authorization": f"Bearer {token}"}

    try:
        with TestClient(app) as client:
            yield {
                "client": client,
                "db": db,
                "hdr": hdr,
                "users": {
                    "rec": u_rec,
                    "rec_new": u_rec_new,
                    "rec_other": u_rec_other,
                    "app1": u_app1,
                    "app2": u_app2,
                    "admin": u_admin,
                },
                "profiles": {
                    "rec": rp_rec,
                    "other": rp_other,
                    "ap1": ap1,
                    "ap2": ap2,
                },
            }
    finally:
        db.close()
        engine.dispose()


def test_dashboard_without_profile_zero_and_populated_counts(recruiter_env):
    from app.models.application import Application
    from app.models.exam import ExamSession, ExamStatus
    from app.models.interview import Interview
    from app.models.job import Job
    from app.models.result import ExamResult

    c, db, hdr, u, p = (
        recruiter_env["client"],
        recruiter_env["db"],
        recruiter_env["hdr"],
        recruiter_env["users"],
        recruiter_env["profiles"],
    )
    now = datetime.now(timezone.utc)

    # Wrong roles blocked
    assert c.get("/recruiter/dashboard", headers=hdr(u["app1"])).status_code == 403
    assert c.get("/recruiter/dashboard", headers=hdr(u["admin"])).status_code == 403

    # Recruiter with NO profile receives HTTP 200 with has_profile=False and zeroed counts
    no_prof = c.get("/recruiter/dashboard", headers=hdr(u["rec_new"]))
    assert no_prof.status_code == 200
    body = no_prof.json()
    assert body["has_profile"] is False
    assert body["recruiter_name"] == "Rec New"
    assert body["total_jobs_posted"] == 0
    assert body["total_applicants"] == 0
    assert body["shortlisted_candidates"] == 0
    assert body["interviews_scheduled"] == 0
    assert body["selected_candidates"] == 0
    assert body["stage_counts"] == {
        "Pending": 0,
        "ATS Passed": 0,
        "Shortlisted": 0,
        "Selected": 0,
        "Rejected": 0,
    }
    assert body["job_status_counts"] == {
        "Pending Approval": 0,
        "Approved": 0,
        "Rejected": 0,
        "Closed": 0,
    }

    # Recruiter with profile and zero jobs
    zero_jobs = c.get("/recruiter/dashboard", headers=hdr(u["rec"])).json()
    assert zero_jobs["has_profile"] is True
    assert zero_jobs["total_jobs_posted"] == 0
    assert sum(zero_jobs["stage_counts"].values()) == 0
    assert sum(zero_jobs["job_status_counts"].values()) == 0

    # Jobs spanning all 4 statuses
    j_pend = Job(recruiter_id=p["rec"].recruiter_id, title="Pend", status=0)
    j_app = Job(recruiter_id=p["rec"].recruiter_id, title="App", status=1)
    j_rej = Job(recruiter_id=p["rec"].recruiter_id, title="Rej", status=2)
    j_cls = Job(recruiter_id=p["rec"].recruiter_id, title="Cls", status=3)
    db.add_all([j_pend, j_app, j_rej, j_cls])
    db.commit()

    # Applications spanning all 5 mutually exclusive stage labels + milestone overlaps
    a_pending = Application(applicant_id=p["ap1"].applicant_id, job_id=j_app.job_id, ats_score=0.0, eligibility_status=0)
    a_ats = Application(applicant_id=p["ap1"].applicant_id, job_id=j_app.job_id, ats_score=65.0, eligibility_status=1)
    a_sl_iv = Application(applicant_id=p["ap1"].applicant_id, job_id=j_app.job_id, ats_score=75.0, eligibility_status=1)
    a_sl_sel = Application(applicant_id=p["ap2"].applicant_id, job_id=j_app.job_id, ats_score=85.0, eligibility_status=1, recruiter_decision="selected")
    a_ats_fail = Application(applicant_id=p["ap2"].applicant_id, job_id=j_app.job_id, ats_score=20.0, eligibility_status=2)
    db.add_all([a_pending, a_ats, a_sl_iv, a_sl_sel, a_ats_fail])
    db.commit()

    es1 = ExamSession(application_id=a_sl_iv.application_id, status=ExamStatus.submitted)
    es2 = ExamSession(application_id=a_sl_sel.application_id, status=ExamStatus.submitted)
    db.add_all([es1, es2])
    db.commit()
    db.add_all([
        ExamResult(exam_id=es1.exam_id, percentage=80.0, status="pass", shortlisted=True),
        ExamResult(exam_id=es2.exam_id, percentage=90.0, status="pass", shortlisted=True, interview_decision="selected"),
        Interview(application_id=a_sl_iv.application_id, meeting_link="https://meet.jit.si/1", scheduled_time=now + timedelta(days=1), status="scheduled", decision="pending", created_at=now),
    ])
    db.commit()

    dash = c.get("/recruiter/dashboard", headers=hdr(u["rec"])).json()
    assert dash["has_profile"] is True
    assert dash["total_jobs_posted"] == 4
    assert dash["job_status_counts"] == {
        "Pending Approval": 1,
        "Approved": 1,
        "Rejected": 1,
        "Closed": 1,
    }
    assert sum(dash["job_status_counts"].values()) == dash["total_jobs_posted"]

    assert dash["total_applicants"] == 5
    assert dash["stage_counts"] == {
        "Pending": 1,
        "ATS Passed": 1,
        "Shortlisted": 1,
        "Selected": 1,
        "Rejected": 1,
    }
    assert sum(dash["stage_counts"].values()) == dash["total_applicants"]

    # Historical milestone KPIs intentionally overlap: both a_sl_iv and a_sl_sel are shortlisted
    assert dash["shortlisted_candidates"] == 2
    assert dash["interviews_scheduled"] == 1
    assert dash["selected_candidates"] == 1


def test_company_profile_validation_verification_resets_and_admin_lock(recruiter_env):
    from app.models.job import Job
    from app.models.recruiter import RecruiterProfile

    c, db, hdr, u, p = (
        recruiter_env["client"],
        recruiter_env["db"],
        recruiter_env["hdr"],
        recruiter_env["users"],
        recruiter_env["profiles"],
    )

    # Role guard & validation
    assert c.post("/recruiter/profile", json={"company_name": "Bad", "company_email": "bad@example.com"}, headers=hdr(u["app1"])).status_code == 403
    assert c.put("/recruiter/profile", json={"company_size": "51-200"}, headers=hdr(u["rec_new"])).status_code == 404
    assert c.post("/recruiter/profile", json={"company_name": "A", "company_email": "valid@example.com"}, headers=hdr(u["rec_new"])).status_code == 422
    assert c.post("/recruiter/profile", json={"company_name": "Valid Co", "company_email": "not-an-email"}, headers=hdr(u["rec_new"])).status_code == 422
    assert c.post("/recruiter/profile", json={"company_name": "X" * 151, "company_email": "valid@example.com"}, headers=hdr(u["rec_new"])).status_code == 422
    assert c.post("/recruiter/profile", json={"company_name": "Valid Co", "company_email": "valid@example.com", "company_size": "1" * 51}, headers=hdr(u["rec_new"])).status_code == 422

    # Valid creation normalizes fields and starts pending_verification
    created = c.post(
        "/recruiter/profile",
        json={"company_name": "  Beta Labs  ", "company_email": "  HR@Beta.Example  ", "company_size": "   "},
        headers=hdr(u["rec_new"]),
    )
    assert created.status_code == 200
    created_data = created.json()["data"]
    assert created_data["company_name"] == "Beta Labs"
    assert created_data["company_email"] == "hr@beta.example"
    assert created_data["company_size"] is None
    assert created_data["verification_status"] == "pending_verification"

    # Duplicate POST blocked
    assert c.post("/recruiter/profile", json={"company_name": "Dup", "company_email": "dup@example.com"}, headers=hdr(u["rec_new"])).status_code == 400

    # Explicit null on required fields -> 400; explicit null on company_size clears it
    assert c.put("/recruiter/profile", json={"company_name": None}, headers=hdr(u["rec"])).status_code == 400
    assert c.put("/recruiter/profile", json={"company_email": None}, headers=hdr(u["rec"])).status_code == 400

    # Existing approved job stays approved regardless of profile verification resets
    approved_job = Job(recruiter_id=p["rec"].recruiter_id, title="Keep Approved", status=1)
    db.add(approved_job)
    db.commit()

    # No-op (case/whitespace only) keeps approved status
    noop = c.put(
        "/recruiter/profile",
        json={"company_name": "  Acme Corp  ", "company_email": "  HR@ACME.EXAMPLE  "},
        headers=hdr(u["rec"]),
    )
    assert noop.status_code == 200
    assert noop.json()["data"]["verification_status"] == "approved"

    # Company-size-only update keeps approved status
    sz = c.put("/recruiter/profile", json={"company_size": "201-500"}, headers=hdr(u["rec"]))
    assert sz.status_code == 200
    assert sz.json()["data"]["verification_status"] == "approved"
    assert sz.json()["data"]["company_size"] == "201-500"

    # Clearing company_size via explicit null keeps approved status
    cleared = c.put("/recruiter/profile", json={"company_size": None}, headers=hdr(u["rec"]))
    assert cleared.status_code == 200
    assert cleared.json()["data"]["verification_status"] == "approved"
    assert cleared.json()["data"]["company_size"] is None

    # Material company_name change on approved profile resets verification to pending_verification
    mat_name = c.put("/recruiter/profile", json={"company_name": "Acme Holdings"}, headers=hdr(u["rec"]))
    assert mat_name.status_code == 200
    assert mat_name.json()["data"]["verification_status"] == "pending_verification"
    db.refresh(approved_job)
    assert approved_job.status == 1  # Job status is NOT silently altered

    # Admin approval freshness & rollback on controlled commit error
    pend_rev = [
        item["review_revision"]
        for item in c.get("/admin/pending-recruiters", headers=hdr(u["admin"])).json()["data"]
        if item["recruiter_id"] == p["rec"].recruiter_id
    ][0]
    assert c.put(f"/admin/approve-recruiter/{p['rec'].recruiter_id}", json={"review_revision": pend_rev}, headers=hdr(u["rec"])).status_code == 403
    assert c.put("/admin/approve-recruiter/99999", json={"review_revision": pend_rev}, headers=hdr(u["admin"])).status_code == 404
    with patch.object(db, "commit", side_effect=RuntimeError("ADMIN_FAIL")):
        assert c.put(f"/admin/approve-recruiter/{p['rec'].recruiter_id}", json={"review_revision": pend_rev}, headers=hdr(u["admin"])).status_code == 500
    assert db.query(RecruiterProfile).filter(RecruiterProfile.recruiter_id == p["rec"].recruiter_id).first().verification_status == 0

    # Admin approves with fresh revision -> material email change resets back to pending_verification
    assert c.put(f"/admin/approve-recruiter/{p['rec'].recruiter_id}", json={"review_revision": pend_rev}, headers=hdr(u["admin"])).status_code == 200
    mat_email = c.put("/recruiter/profile", json={"company_email": "new-hr@acme.example"}, headers=hdr(u["rec"]))
    assert mat_email.status_code == 200
    assert mat_email.json()["data"]["verification_status"] == "pending_verification"

    # Admin rejects with fresh revision -> size-only stays rejected, material change returns to pending_verification
    pend_rev_2 = [
        item["review_revision"]
        for item in c.get("/admin/pending-recruiters", headers=hdr(u["admin"])).json()["data"]
        if item["recruiter_id"] == p["rec"].recruiter_id
    ][0]
    assert c.put(f"/admin/reject-recruiter/{p['rec'].recruiter_id}", json={"review_revision": pend_rev_2}, headers=hdr(u["admin"])).status_code == 200
    stay_rej = c.put("/recruiter/profile", json={"company_size": "51-200"}, headers=hdr(u["rec"]))
    assert stay_rej.status_code == 200
    assert stay_rej.json()["data"]["verification_status"] == "rejected"

    resub = c.put("/recruiter/profile", json={"company_email": "verified-hr@acme.example"}, headers=hdr(u["rec"]))
    assert resub.status_code == 200
    assert resub.json()["data"]["verification_status"] == "pending_verification"


def test_job_posting_verification_validation_and_deadlines(recruiter_env):
    from app.models.job import Job

    c, db, hdr, u, p = (
        recruiter_env["client"],
        recruiter_env["db"],
        recruiter_env["hdr"],
        recruiter_env["users"],
        recruiter_env["profiles"],
    )

    valid_payload = {
        "title": "Backend Engineer",
        "description": "Build reliable backend APIs and maintain database integrity across services.",
        "required_skills": " Python , FastAPI ,  , SQL ",
        "required_skill_level": "Intermediate",
        "experience_required": "2-4 years",
        "salary": "18L-24L",
        "location": "Remote",
        "job_type": "Full-time",
        "last_date": date.today().isoformat(),
    }

    # No profile -> 400; pending -> 403; rejected -> 403
    assert c.post("/jobs/", json=valid_payload, headers=hdr(u["rec_new"])).status_code == 400
    assert c.post("/jobs/", json=valid_payload, headers=hdr(u["app1"])).status_code == 403

    p["rec"].verification_status = 0
    db.commit()
    assert c.post("/jobs/", json=valid_payload, headers=hdr(u["rec"])).status_code == 403

    p["rec"].verification_status = 2
    db.commit()
    assert c.post("/jobs/", json=valid_payload, headers=hdr(u["rec"])).status_code == 403

    # Re-approve
    p["rec"].verification_status = 1
    db.commit()

    # Schema & enum validation
    assert c.post("/jobs/", json={**valid_payload, "job_type": "Hybrid"}, headers=hdr(u["rec"])).status_code == 422
    assert c.post("/jobs/", json={**valid_payload, "required_skill_level": "Expert"}, headers=hdr(u["rec"])).status_code == 422
    assert c.post("/jobs/", json={**valid_payload, "description": "Too short"}, headers=hdr(u["rec"])).status_code == 422
    assert c.post("/jobs/", json={**valid_payload, "required_skills": " , , "}, headers=hdr(u["rec"])).status_code == 422
    assert c.post("/jobs/", json={**valid_payload, "title": "T" * 151}, headers=hdr(u["rec"])).status_code == 422

    # Deadline checks: invalid format -> 400; yesterday -> 400; today -> 200; None -> 200
    assert c.post("/jobs/", json={**valid_payload, "last_date": "not-a-date"}, headers=hdr(u["rec"])).status_code == 400
    yesterday = (date.today() - timedelta(days=1)).isoformat()
    assert c.post("/jobs/", json={**valid_payload, "last_date": yesterday}, headers=hdr(u["rec"])).status_code == 400

    with patch.object(db, "commit", side_effect=RuntimeError("JOB_FAIL")):
        assert c.post("/jobs/", json=valid_payload, headers=hdr(u["rec"])).status_code == 500
    assert db.query(Job).count() == 0

    r_today = c.post("/jobs/", json=valid_payload, headers=hdr(u["rec"]))
    assert r_today.status_code == 200
    job_row = db.query(Job).filter(Job.job_id == r_today.json()["data"]["job_id"]).first()
    assert job_row.status == 0  # Pending Approval
    assert job_row.required_skills == "Python, FastAPI, SQL"

    r_none = c.post("/jobs/", json={**valid_payload, "last_date": None}, headers=hdr(u["rec"]))
    assert r_none.status_code == 200


def test_jobs_parity_zero_scores_determinism_and_privacy(recruiter_env):
    from app.models.application import Application
    from app.models.coding_submission import CodingStatus, CodingSubmission
    from app.models.exam import ExamSession, ExamStatus
    from app.models.job import Job
    from app.models.result import ExamResult

    c, db, hdr, u, p = (
        recruiter_env["client"],
        recruiter_env["db"],
        recruiter_env["hdr"],
        recruiter_env["users"],
        recruiter_env["profiles"],
    )
    now = datetime.now(timezone.utc)

    j_main = Job(recruiter_id=p["rec"].recruiter_id, title="Main Role", status=1, last_date=date.today() + timedelta(days=5))
    j_other = Job(recruiter_id=p["other"].recruiter_id, title="Other Role", status=1)
    db.add_all([j_main, j_other])
    db.commit()

    # 1. Pending (0.0 ATS score, no exam)
    a_pend = Application(applicant_id=p["ap1"].applicant_id, job_id=j_main.job_id, ats_score=0.0, eligibility_status=0, applied_at=now - timedelta(hours=4))
    # 2. ATS passed only (no exam)
    a_ats_only = Application(applicant_id=p["ap2"].applicant_id, job_id=j_main.job_id, ats_score=62.0, eligibility_status=1, applied_at=now - timedelta(hours=3))
    # 3. ATS passed + genuine 0.0% exam fail + multiple coding submissions (incl. mismatched user)
    a_zero_exam = Application(applicant_id=p["ap1"].applicant_id, job_id=j_main.job_id, ats_score=70.0, eligibility_status=1, applied_at=now - timedelta(hours=2))
    # 4. ATS passed + exam pass + selected via Application.recruiter_decision (no ExamResult decision)
    a_qual = Application(applicant_id=p["ap1"].applicant_id, job_id=j_main.job_id, ats_score=80.0, eligibility_status=1, recruiter_decision="selected", applied_at=now - timedelta(hours=1))
    db.add_all([a_pend, a_ats_only, a_zero_exam, a_qual])
    db.commit()

    es_zero = ExamSession(application_id=a_zero_exam.application_id, status=ExamStatus.submitted)
    es_qual = ExamSession(application_id=a_qual.application_id, status=ExamStatus.submitted)
    db.add_all([es_zero, es_qual])
    db.commit()

    db.add_all([
        ExamResult(exam_id=es_zero.exam_id, percentage=0.0, status="fail", shortlisted=False),
        ExamResult(exam_id=es_qual.exam_id, percentage=85.0, status="pass", shortlisted=True, interview_decision=None),
        # Older Q1 submission
        CodingSubmission(user_id=u["app1"].user_id, question_id=1, exam_id=es_zero.exam_id, question_number=1, code="x", language="python", status=CodingStatus.failed, score=50.0, passed_tests=1, total_tests=2, efficiency_score=80.0, quality_score=75.0, ai_score=90.0, behavior_score=40.0, final_score=700.0, ai_review_summary="SECRET_LLM_REVIEW"),
        # Newer Q2 submission with genuine 0.0 score (should be selected deterministically!)
        CodingSubmission(user_id=u["app1"].user_id, question_id=2, exam_id=es_zero.exam_id, question_number=2, code="y", language="python", status=CodingStatus.failed, score=0.0, passed_tests=0, total_tests=3, efficiency_score=10.0, quality_score=20.0, ai_score=30.0, behavior_score=20.0, final_score=150.0, ai_review_summary="NEWER_SECRET_LLM_REVIEW"),
        # Mismatched user submission on same exam_id (MUST be ignored!)
        CodingSubmission(user_id=u["app2"].user_id, question_id=3, exam_id=es_zero.exam_id, question_number=9, code="z", language="python", status=CodingStatus.passed, score=100.0, passed_tests=5, total_tests=5, final_score=999.0),
    ])
    db.commit()

    # Ownership & filter validation
    assert c.get(f"/recruiter/applicants/{j_other.job_id}", headers=hdr(u["rec"])).status_code == 404
    assert c.get(f"/recruiter/applicants/{j_main.job_id}", headers=hdr(u["app1"])).status_code == 403
    assert c.get(f"/recruiter/applicants/{j_main.job_id}", params={"filter": "bogus"}, headers=hdr(u["rec"])).status_code == 400

    # Parity between GET /recruiter/jobs and GET /recruiter/applicants/{job_id}
    jobs = c.get("/recruiter/jobs", headers=hdr(u["rec"])).json()["data"]
    assert len(jobs) == 1
    assert jobs[0]["total_applicants"] == 4
    assert jobs[0]["ats_passed_applicants"] == 3
    assert jobs[0]["qualified_applicants"] == 1
    assert jobs[0]["last_date"] == (date.today() + timedelta(days=5)).isoformat()

    qual_list = c.get(f"/recruiter/applicants/{j_main.job_id}", params={"filter": "qualified"}, headers=hdr(u["rec"])).json()["data"]
    ats_list = c.get(f"/recruiter/applicants/{j_main.job_id}", params={"filter": "all_passed"}, headers=hdr(u["rec"])).json()["data"]
    assert qual_list["total_shown"] == jobs[0]["qualified_applicants"] == 1
    assert ats_list["total_shown"] == jobs[0]["ats_passed_applicants"] == 3

    all_rows = c.get(f"/recruiter/applicants/{j_main.job_id}", params={"filter": "all"}, headers=hdr(u["rec"])).json()["data"]["applicants"]
    by_id = {row["application_id"]: row for row in all_rows}

    # Genuine numeric 0.0 preserved; missing exam score is None
    assert by_id[a_pend.application_id]["ats_score"] == 0.0
    assert by_id[a_pend.application_id]["exam_percentage"] is None
    assert by_id[a_pend.application_id]["exam_status"] is None

    row_zero = by_id[a_zero_exam.application_id]
    assert row_zero["exam_percentage"] == 0.0
    assert row_zero["exam_status"] == "fail"
    assert row_zero["exam_passed"] is False
    # Deterministic Q2 submission for app1 (ignores mismatched app2 Q9!)
    assert row_zero["test_case_score"] == 0.0
    assert row_zero["coding_passed_tests"] == 0
    assert row_zero["coding_total_tests"] == 3
    assert row_zero["coding_status"] == "failed"
    assert row_zero["coding_submissions_count"] == 2

    # Privacy boundary: all withheld fields must be None; filesystem path hidden
    for row in all_rows:
        assert row["resume_path"] is None
        assert row["final_score"] is None
        assert row["efficiency_score"] is None
        assert row["quality_score"] is None
        assert row["ai_score"] is None
        assert row["behavior_score"] is None
        assert row["ai_review_summary"] is None
        assert row["rank"] is None
    assert by_id[a_zero_exam.application_id]["has_resume"] is True
    assert by_id[a_ats_only.application_id]["has_resume"] is False

    # Canonical final decision reflected even when ExamResult.interview_decision is None
    assert by_id[a_qual.application_id]["interview_decision"] == "selected"
    assert by_id[a_qual.application_id]["pipeline_stage"] == "selected"


def test_recruiter_decision_strict_first_writer_wins(recruiter_env):
    from app.models.application import Application
    from app.models.audit_log import AuditLog
    from app.models.interview import Interview
    from app.models.job import Job
    from app.models.notification import Notification

    c, db, hdr, u, p = (
        recruiter_env["client"],
        recruiter_env["db"],
        recruiter_env["hdr"],
        recruiter_env["users"],
        recruiter_env["profiles"],
    )
    now = datetime.now(timezone.utc)
    job = Job(recruiter_id=p["rec"].recruiter_id, title="Role", status=1)
    db.add(job)
    db.commit()

    a_iv = Application(applicant_id=p["ap1"].applicant_id, job_id=job.job_id, ats_score=80.0, eligibility_status=1)
    a_sched = Application(applicant_id=p["ap1"].applicant_id, job_id=job.job_id, ats_score=80.0, eligibility_status=1)
    a_comp = Application(applicant_id=p["ap1"].applicant_id, job_id=job.job_id, ats_score=80.0, eligibility_status=1)
    a_canc = Application(applicant_id=p["ap2"].applicant_id, job_id=job.job_id, ats_score=80.0, eligibility_status=1)
    db.add_all([a_iv, a_sched, a_comp, a_canc])
    db.commit()

    db.add_all([
        Interview(application_id=a_sched.application_id, meeting_link="https://meet.jit.si/s", scheduled_time=now + timedelta(days=1), status="scheduled", decision="pending", created_at=now),
        Interview(application_id=a_comp.application_id, meeting_link="https://meet.jit.si/c", scheduled_time=now - timedelta(days=1), status="completed", decision="pending", created_at=now),
        Interview(application_id=a_canc.application_id, meeting_link="https://meet.jit.si/x", scheduled_time=now - timedelta(days=2), status="cancelled", decision="rejected", created_at=now - timedelta(days=2)),
    ])
    db.commit()

    # Auth, ownership, invalid input
    assert c.post(f"/recruiter/decision/{a_iv.application_id}", json={"decision": "interview"}, headers=hdr(u["app1"])).status_code == 403
    assert c.post(f"/recruiter/decision/{a_iv.application_id}", json={"decision": "interview"}, headers=hdr(u["rec_other"])).status_code == 403
    assert c.post(f"/recruiter/decision/{a_iv.application_id}", json={"decision": "interview"}, headers=hdr(u["rec_new"])).status_code == 404
    assert c.post(f"/recruiter/decision/{a_iv.application_id}", json={"decision": "maybe"}, headers=hdr(u["rec"])).status_code == 400

    # Rollback on commit failure creates zero audit logs or notifications
    with patch.object(db, "commit", side_effect=RuntimeError("DEC_COMMIT_FAIL")):
        assert c.post(f"/recruiter/decision/{a_iv.application_id}", json={"decision": "interview"}, headers=hdr(u["rec"])).status_code == 500
    assert db.query(Application).filter(Application.application_id == a_iv.application_id).first().recruiter_decision is None
    assert db.query(AuditLog).filter(AuditLog.application_id == a_iv.application_id).count() == 0
    assert db.query(Notification).count() == 0

    # First write ('interview') succeeds with exactly 1 audit log and 0 notifications
    assert c.post(f"/recruiter/decision/{a_iv.application_id}", json={"decision": "interview"}, headers=hdr(u["rec"])).status_code == 200
    assert db.query(AuditLog).filter(AuditLog.application_id == a_iv.application_id).count() == 1
    assert db.query(Notification).count() == 0

    # Repeated 'interview' -> 409 (no duplicate audit log!)
    assert c.post(f"/recruiter/decision/{a_iv.application_id}", json={"decision": "interview"}, headers=hdr(u["rec"])).status_code == 409
    assert db.query(AuditLog).filter(AuditLog.application_id == a_iv.application_id).count() == 1

    # Overwriting 'interview' with 'reject' -> 409 (strict first-writer-wins!)
    assert c.post(f"/recruiter/decision/{a_iv.application_id}", json={"decision": "reject"}, headers=hdr(u["rec"])).status_code == 409
    assert db.query(Application).filter(Application.application_id == a_iv.application_id).first().recruiter_decision == "interview"
    assert db.query(AuditLog).filter(AuditLog.application_id == a_iv.application_id).count() == 1
    assert db.query(Notification).count() == 0

    # Active scheduled interview blocks both pre-interview decisions
    assert c.post(f"/recruiter/decision/{a_sched.application_id}", json={"decision": "reject"}, headers=hdr(u["rec"])).status_code == 409
    assert c.post(f"/recruiter/decision/{a_sched.application_id}", json={"decision": "interview"}, headers=hdr(u["rec"])).status_code == 409

    # Completed interview blocks both pre-interview decisions
    assert c.post(f"/recruiter/decision/{a_comp.application_id}", json={"decision": "reject"}, headers=hdr(u["rec"])).status_code == 409
    assert c.post(f"/recruiter/decision/{a_comp.application_id}", json={"decision": "interview"}, headers=hdr(u["rec"])).status_code == 409

    # Historical cancelled interview with recruiter_decision=None remains eligible
    assert c.post(f"/recruiter/decision/{a_canc.application_id}", json={"decision": "interview"}, headers=hdr(u["rec"])).status_code == 200
    assert db.query(AuditLog).filter(AuditLog.application_id == a_canc.application_id).count() == 1


def test_canonical_and_legacy_interview_consistency_and_ordering(recruiter_env):
    from app.models.application import Application
    from app.models.audit_log import AuditLog
    from app.models.interview import Interview
    from app.models.job import Job
    from app.models.notification import Notification

    c, db, hdr, u, p = (
        recruiter_env["client"],
        recruiter_env["db"],
        recruiter_env["hdr"],
        recruiter_env["users"],
        recruiter_env["profiles"],
    )
    now = datetime.now(timezone.utc)
    j1 = Job(recruiter_id=p["rec"].recruiter_id, title="Role 1", status=1)
    j2 = Job(recruiter_id=p["other"].recruiter_id, title="Other Role", status=1)
    db.add_all([j1, j2])
    db.commit()

    a1 = Application(applicant_id=p["ap1"].applicant_id, job_id=j1.job_id, ats_score=80.0, eligibility_status=1)
    a2 = Application(applicant_id=p["ap1"].applicant_id, job_id=j1.job_id, ats_score=80.0, eligibility_status=1)
    a_other = Application(applicant_id=p["ap1"].applicant_id, job_id=j2.job_id, ats_score=80.0, eligibility_status=1)
    db.add_all([a1, a2, a_other])
    db.commit()

    # Older cancelled interview on a1 (and one on other recruiter's job)
    old_iv = Interview(
        application_id=a1.application_id,
        meeting_link="https://meet.jit.si/old",
        scheduled_time=now - timedelta(days=5),
        status="cancelled",
        decision="rejected",
        created_at=now - timedelta(days=5),
    )
    other_iv = Interview(
        application_id=a_other.application_id,
        meeting_link="https://meet.jit.si/other",
        scheduled_time=now + timedelta(days=3),
        status="scheduled",
        decision="pending",
        created_at=now,
    )
    db.add_all([old_iv, other_iv])
    db.commit()

    with patch("app.routes.interview.generate_interview_questions", return_value=["Q1"]), patch(
        "app.routes.recruiter.generate_interview_questions", return_value=["Q2"]
    ):
        # Controlled commit failure on legacy schedule -> 0 interview, 0 audit, 0 notification
        with patch.object(db, "commit", side_effect=RuntimeError("LEGACY_SCHED_FAIL")):
            assert c.post(
                "/recruiter/interview/schedule",
                json={"application_id": a2.application_id, "scheduled_time": "2027-06-01 10:00"},
                headers=hdr(u["rec"]),
            ).status_code == 500
        assert db.query(Interview).filter(Interview.application_id == a2.application_id).count() == 0
        assert db.query(AuditLog).filter(AuditLog.application_id == a2.application_id).count() == 0
        assert db.query(Notification).count() == 0

        # Canonical schedule on a1; legacy schedule on a2 -> BOTH write AuditLog + Notification
        r1 = c.post(f"/interview/schedule/{a1.application_id}", json={"scheduled_time": "2027-06-10 10:00"}, headers=hdr(u["rec"]))
        r2 = c.post("/recruiter/interview/schedule", json={"application_id": a2.application_id, "scheduled_time": "2027-06-05 10:00"}, headers=hdr(u["rec"]))
        assert r1.status_code == 200
        assert r2.status_code == 200
        assert db.query(AuditLog).filter(AuditLog.application_id == a1.application_id, AuditLog.decision == "interview_scheduled").count() == 1
        assert db.query(AuditLog).filter(AuditLog.application_id == a2.application_id, AuditLog.decision == "interview_scheduled").count() == 1
        assert db.query(Notification).count() == 2

    # GET /interview/applicant/{id} must return the LATEST interview (not old cancelled) and exclude other recruiter
    by_app = c.get(f"/interview/applicant/{p['ap1'].applicant_id}", headers=hdr(u["rec"])).json()["data"]
    assert by_app["total_found"] == 2
    iv_map = {item["application_id"]: item for item in by_app["interviews"]}
    assert iv_map[a1.application_id]["status"] == "scheduled"
    assert iv_map[a1.application_id]["meeting_link"] != "https://meet.jit.si/old"
    assert a_other.application_id not in iv_map

    # GET /recruiter/interviews preserves historical rows in deterministic DESC order
    all_ivs = c.get("/recruiter/interviews", headers=hdr(u["rec"])).json()["data"]
    assert len(all_ivs) == 3
    times = [item["time"] for item in all_ivs]
    assert times == sorted(times, reverse=True)
    assert all_ivs[-1]["status"] == "cancelled"
    assert all(item["application_id"] != a_other.application_id for item in all_ivs)

    # Controlled commit failure on reschedule -> 0 new notifications, 0 reschedule audits, original time kept
    a1_iv = db.query(Interview).filter(Interview.application_id == a1.application_id, Interview.status == "scheduled").first()
    a1_iv_time = a1_iv.scheduled_time.strftime("%Y-%m-%d %H:%M")
    notif_before = db.query(Notification).count()
    with patch.object(db, "commit", side_effect=RuntimeError("RESCHED_FAIL")):
        assert c.post(
            "/recruiter/interview/reschedule",
            json={
                "application_id": a1.application_id,
                "expected_interview_id": a1_iv.interview_id,
                "expected_scheduled_time": a1_iv_time,
                "scheduled_time": "2027-07-01 12:00",
            },
            headers=hdr(u["rec"]),
        ).status_code == 500
    assert db.query(Notification).count() == notif_before
    assert db.query(AuditLog).filter(AuditLog.application_id == a1.application_id, AuditLog.decision == "interview_rescheduled").count() == 0

    # Advance a2's scheduled interview to elapsed time so post-interview decision is permitted
    a2_iv = db.query(Interview).filter(Interview.application_id == a2.application_id, Interview.status == "scheduled").first()
    a2_iv.scheduled_time = datetime.now().replace(second=0, microsecond=0) - timedelta(hours=1)
    db.commit()

    # Controlled commit failure on legacy result -> 0 new audit logs, 0 new notifications
    with patch.object(db, "commit", side_effect=RuntimeError("RESULT_FAIL")):
        assert c.post(
            "/recruiter/interview/result",
            json={"application_id": a2.application_id, "decision": "selected", "feedback": "Good"},
            headers=hdr(u["rec"]),
        ).status_code == 500
    assert db.query(AuditLog).filter(AuditLog.application_id == a2.application_id, AuditLog.decision == "interview_selected").count() == 0
    assert db.query(Notification).count() == notif_before

    # Legacy result writes AuditLog + Notification and matches applicant-facing view
    assert c.post(
        "/recruiter/interview/result",
        json={"application_id": a2.application_id, "decision": "selected", "feedback": "Strong skills"},
        headers=hdr(u["rec"]),
    ).status_code == 200
    assert db.query(AuditLog).filter(AuditLog.application_id == a2.application_id, AuditLog.decision == "interview_selected").count() == 1
    assert db.query(Notification).count() == notif_before + 1

    app_apps = {a["application_id"]: a for a in c.get("/applicant/applications", headers=hdr(u["app1"])).json()["data"]}
    assert app_apps[a2.application_id]["status"] == "Selected"
    assert app_apps[a1.application_id]["interview_scheduled"] is True


def test_step7b5_interview_lifecycle_and_applicant_parity(recruiter_env):
    """
    Focused isolated SQLite regression test covering all authoritative Step 7B-5
    endpoints selected for the frontend:
      - POST /recruiter/decision/{application_id}
      - POST /interview/schedule/{application_id}
      - GET  /recruiter/interviews
      - POST /recruiter/interview/reschedule
      - POST /interview/result/{application_id}
      - GET  /interview/my-interview/{application_id}
      - Applicant-facing status parity (dashboard, applications, interviews).
    """
    from app.models.application import Application
    from app.models.audit_log import AuditLog
    from app.models.interview import Interview
    from app.models.job import Job
    from app.models.notification import Notification

    c, db, hdr, u, p = (
        recruiter_env["client"],
        recruiter_env["db"],
        recruiter_env["hdr"],
        recruiter_env["users"],
        recruiter_env["profiles"],
    )
    job = Job(recruiter_id=p["rec"].recruiter_id, title="Lifecycle Role", status=1)
    db.add(job)
    db.commit()

    a_sel = Application(applicant_id=p["ap1"].applicant_id, job_id=job.job_id, ats_score=78.0, eligibility_status=1)
    a_rej = Application(applicant_id=p["ap2"].applicant_id, job_id=job.job_id, ats_score=72.0, eligibility_status=1)
    db.add_all([a_sel, a_rej])
    db.commit()

    # No-profile recruiter gets empty interview list; wrong roles get 403
    assert c.get("/recruiter/interviews", headers=hdr(u["rec_new"])).status_code == 200
    assert c.get("/recruiter/interviews", headers=hdr(u["rec_new"])).json()["data"] == []
    assert c.get("/recruiter/interviews", headers=hdr(u["app1"])).status_code == 403
    assert c.get("/recruiter/interviews", headers=hdr(u["admin"])).status_code == 403

    # 1. Explicit invitation -> 1 audit, 0 notifications; duplicate / flip -> 409 with no extra side effects
    inv = c.post(f"/recruiter/decision/{a_sel.application_id}", json={"decision": "interview"}, headers=hdr(u["rec"]))
    assert inv.status_code == 200
    assert db.query(AuditLog).filter(AuditLog.application_id == a_sel.application_id).count() == 1
    assert db.query(Notification).count() == 0

    assert c.post(f"/recruiter/decision/{a_sel.application_id}", json={"decision": "interview"}, headers=hdr(u["rec"])).status_code == 409
    assert c.post(f"/recruiter/decision/{a_sel.application_id}", json={"decision": "reject"}, headers=hdr(u["rec"])).status_code == 409
    assert db.query(AuditLog).filter(AuditLog.application_id == a_sel.application_id).count() == 1
    assert db.query(Notification).count() == 0

    # Before scheduling, applicant my-interview returns 404
    assert c.get(f"/interview/my-interview/{a_sel.application_id}", headers=hdr(u["app1"])).status_code == 404

    # 2. Canonical scheduling: auth, invalid format, success, duplicate 409
    assert c.post(f"/interview/schedule/{a_sel.application_id}", json={"scheduled_time": "2027-08-01 10:00"}, headers=hdr(u["app1"])).status_code == 403
    assert c.post(f"/interview/schedule/{a_sel.application_id}", json={"scheduled_time": "2027-08-01 10:00"}, headers=hdr(u["rec_other"])).status_code == 403
    assert c.post(f"/interview/schedule/{a_sel.application_id}", json={"scheduled_time": "bad-time"}, headers=hdr(u["rec"])).status_code == 400

    with patch("app.routes.interview.generate_interview_questions", return_value=["Q1", "Q2"]):
        sched_sel = c.post(
            f"/interview/schedule/{a_sel.application_id}",
            json={"scheduled_time": "2027-08-01 10:00", "notes": "Panel intro"},
            headers=hdr(u["rec"]),
        )
        assert sched_sel.status_code == 200
        sched_body = sched_sel.json()
        assert sched_body["interview_id"] > 0
        assert sched_body["questions_generated"] == 2
        assert sched_body["meeting_link"].startswith("https://")
        assert sched_body["scheduled_time"] == "2027-08-01 10:00"

        # Duplicate active interview -> 409 with zero extra audits/notifications
        notif_after_sched = db.query(Notification).count()
        assert c.post(f"/interview/schedule/{a_sel.application_id}", json={"scheduled_time": "2027-08-02 10:00"}, headers=hdr(u["rec"])).status_code == 409
        assert db.query(AuditLog).filter(AuditLog.application_id == a_sel.application_id, AuditLog.decision == "interview_scheduled").count() == 1
        assert db.query(Notification).count() == notif_after_sched

        # Schedule a_rej directly (also valid per backend contract)
        assert c.post(f"/interview/schedule/{a_rej.application_id}", json={"scheduled_time": "2027-08-03 14:30"}, headers=hdr(u["rec"])).status_code == 200

    # 3. GET /interview/my-interview/{id} ownership & parity
    assert c.get(f"/interview/my-interview/{a_sel.application_id}", headers=hdr(u["app2"])).status_code == 403
    assert c.get(f"/interview/my-interview/{a_sel.application_id}", headers=hdr(u["rec"])).status_code == 403
    my_iv = c.get(f"/interview/my-interview/{a_sel.application_id}", headers=hdr(u["app1"]))
    assert my_iv.status_code == 200
    assert my_iv.json()["data"]["status"] == "scheduled"
    assert my_iv.json()["data"]["meeting_link"] == sched_body["meeting_link"]

    # 4. Reschedule validation, auth, freshness, atomic audit, and side-effect check
    notif_before_resched = db.query(Notification).count()
    rs_base = {
        "application_id": a_sel.application_id,
        "expected_interview_id": sched_body["interview_id"],
        "expected_scheduled_time": "2027-08-01 10:00",
    }
    assert c.post("/recruiter/interview/reschedule", json={**rs_base, "scheduled_time": "2027-08-04 11:00"}, headers=hdr(u["app1"])).status_code == 403
    assert c.post("/recruiter/interview/reschedule", json={**rs_base, "scheduled_time": "2027-08-04 11:00"}, headers=hdr(u["rec_other"])).status_code == 403
    assert c.post("/recruiter/interview/reschedule", json={**rs_base, "scheduled_time": "invalid"}, headers=hdr(u["rec"])).status_code == 400
    assert db.query(Notification).count() == notif_before_resched
    assert db.query(AuditLog).filter(AuditLog.application_id == a_sel.application_id, AuditLog.decision == "interview_rescheduled").count() == 0

    resched_ok = c.post(
        "/recruiter/interview/reschedule",
        json={**rs_base, "scheduled_time": "2027-08-04 11:15"},
        headers=hdr(u["rec"]),
    )
    assert resched_ok.status_code == 200
    assert resched_ok.json()["data"]["scheduled_time"] == "2027-08-04 11:15"
    assert resched_ok.json()["data"]["interview_id"] == sched_body["interview_id"]
    assert db.query(Notification).count() == notif_before_resched + 1
    assert db.query(AuditLog).filter(AuditLog.application_id == a_sel.application_id, AuditLog.decision == "interview_rescheduled").count() == 1

    # 5. Premature final decision blocked (409) before scheduled time elapses
    assert c.post(f"/interview/result/{a_sel.application_id}", json={"decision": "selected"}, headers=hdr(u["rec_other"])).status_code == 403
    assert c.post(f"/interview/result/{a_sel.application_id}", json={"decision": "selected"}, headers=hdr(u["app1"])).status_code == 403
    assert c.post(f"/interview/result/{a_sel.application_id}", json={"decision": "selected"}, headers=hdr(u["rec"])).status_code == 409

    # Advance scheduled times to elapsed local wall clock to finalize
    elapsed_dt = datetime.now().replace(second=0, microsecond=0) - timedelta(hours=1)
    for app_id in (a_sel.application_id, a_rej.application_id):
        row = db.query(Interview).filter(Interview.application_id == app_id, Interview.status == "scheduled").first()
        row.scheduled_time = elapsed_dt
    db.commit()

    r_sel = c.post(f"/interview/result/{a_sel.application_id}", json={"decision": "selected"}, headers=hdr(u["rec"]))
    r_rej = c.post(f"/interview/result/{a_rej.application_id}", json={"decision": "rejected"}, headers=hdr(u["rec"]))
    assert r_sel.status_code == 200
    assert r_rej.status_code == 200

    # Terminal decision protection across ALL endpoints with zero extra side effects
    notif_after_final = db.query(Notification).count()
    audit_after_final = db.query(AuditLog).count()
    elapsed_str = elapsed_dt.strftime("%Y-%m-%d %H:%M")
    assert c.post(f"/interview/result/{a_sel.application_id}", json={"decision": "rejected"}, headers=hdr(u["rec"])).status_code == 409
    assert c.post(f"/interview/result/{a_sel.application_id}", json={"decision": "selected"}, headers=hdr(u["rec"])).status_code == 409
    assert c.post(f"/recruiter/decision/{a_sel.application_id}", json={"decision": "reject"}, headers=hdr(u["rec"])).status_code == 409
    assert c.post(
        "/recruiter/interview/reschedule",
        json={
            "application_id": a_sel.application_id,
            "expected_interview_id": sched_body["interview_id"],
            "expected_scheduled_time": elapsed_str,
            "scheduled_time": "2027-08-09 10:00",
        },
        headers=hdr(u["rec"]),
    ).status_code == 409
    assert c.post(f"/interview/schedule/{a_sel.application_id}", json={"scheduled_time": "2027-08-09 10:00"}, headers=hdr(u["rec"])).status_code == 409
    assert db.query(Notification).count() == notif_after_final
    assert db.query(AuditLog).count() == audit_after_final

    # Cancelled interview blocks canonical result endpoint and reschedule with 409
    a_canc = Application(applicant_id=p["ap1"].applicant_id, job_id=job.job_id, ats_score=75.0, eligibility_status=1)
    db.add(a_canc)
    db.commit()
    iv_canc = Interview(application_id=a_canc.application_id, meeting_link="https://meet.jit.si/canc", scheduled_time=datetime(2027, 8, 5, 10, 0), status="cancelled", decision="pending")
    db.add(iv_canc)
    db.commit()
    assert c.post(f"/interview/result/{a_canc.application_id}", json={"decision": "selected"}, headers=hdr(u["rec"])).status_code == 409
    assert c.post(
        "/recruiter/interview/reschedule",
        json={
            "application_id": a_canc.application_id,
            "expected_interview_id": iv_canc.interview_id,
            "expected_scheduled_time": "2027-08-05 10:00",
            "scheduled_time": "2027-08-06 10:00",
        },
        headers=hdr(u["rec"]),
    ).status_code == 409

    # 6. Cross-portal applicant consistency: terminal rows are NOT active scheduled interviews
    app1_dash = c.get("/applicant/dashboard", headers=hdr(u["app1"])).json()["data"]
    app2_dash = c.get("/applicant/dashboard", headers=hdr(u["app2"])).json()["data"]
    assert app1_dash["selected"] == 1 and app1_dash["interviews_scheduled"] == 0
    assert app2_dash["rejected"] == 1 and app2_dash["interviews_scheduled"] == 0

    app1_apps = {r["application_id"]: r for r in c.get("/applicant/applications", headers=hdr(u["app1"])).json()["data"]}
    assert app1_apps[a_sel.application_id]["status"] == "Selected"
    assert app1_apps[a_sel.application_id]["interview_scheduled"] is False
    app1_ivs = {r["application_id"]: r for r in c.get("/applicant/interviews", headers=hdr(u["app1"])).json()["data"]}
    assert app1_ivs[a_sel.application_id]["status"] == "completed"
    assert app1_ivs[a_sel.application_id]["decision"] == "selected"


def test_step7c11_integrity_freshness_time_and_post_commit(recruiter_env):
    """
    Isolated SQLite regression tests for Step 7C-1.1 corrections:
      - Existing duplicate recruiter profiles detected safely (409, no merge/delete).
      - Admin approval/rejection freshness (review_revision missing/malformed/wrong/stale).
      - Reschedule identity + timestamp freshness + atomic AuditLog.
      - Authoritative latest_interview_id on GET /recruiter/applicants/{job_id}.
      - Strict naive timestamp parsing (rejects Z, offsets, T, seconds, past times).
      - Premature final decision guard (409) & completed-pending guard (409).
      - Post-commit notification isolation & zero post-commit db.refresh calls.
    """
    from app.models.application import Application
    from app.models.audit_log import AuditLog
    from app.models.interview import Interview
    from app.models.job import Job
    from app.models.recruiter import RecruiterProfile
    from app.models.user import User
    from app.utils.security import hash_password

    c, db, hdr, u, p = (
        recruiter_env["client"],
        recruiter_env["db"],
        recruiter_env["hdr"],
        recruiter_env["users"],
        recruiter_env["profiles"],
    )

    # 1. Existing duplicate recruiter profiles fail safely with 409 (no auto-merge/delete)
    dup_user = User(name="DupRec", email="duprec@example.test", password=hash_password("Pass1234"), role="recruiter")
    db.add(dup_user)
    db.commit()
    db.add_all([
        RecruiterProfile(user_id=dup_user.user_id, company_name="One", company_email="one@example.com", verification_status=0),
        RecruiterProfile(user_id=dup_user.user_id, company_name="Two", company_email="two@example.com", verification_status=0),
    ])
    db.commit()
    assert c.post("/recruiter/profile", json={"company_name": "Three", "company_email": "three@example.com"}, headers=hdr(dup_user)).status_code == 409
    assert c.put("/recruiter/profile", json={"company_size": "11-50"}, headers=hdr(dup_user)).status_code == 409
    assert db.query(RecruiterProfile).filter(RecruiterProfile.user_id == dup_user.user_id).count() == 2

    # 2. Admin approval/rejection freshness tokens
    r_new = c.post("/recruiter/profile", json={"company_name": "Fresh Co", "company_email": "hr@freshco.com"}, headers=hdr(u["rec_new"]))
    assert r_new.status_code == 200
    new_rid = r_new.json()["data"]["recruiter_id"]

    pend = {x["recruiter_id"]: x for x in c.get("/admin/pending-recruiters", headers=hdr(u["admin"])).json()["data"]}
    fresh_rev = pend[new_rid]["review_revision"]
    assert fresh_rev.startswith("rv1.")

    # Missing & malformed revisions rejected
    assert c.put(f"/admin/approve-recruiter/{new_rid}", json={}, headers=hdr(u["admin"])).status_code == 422
    assert c.put(f"/admin/approve-recruiter/{new_rid}", json={"review_revision": "bad_format_1234567890"}, headers=hdr(u["admin"])).status_code == 400
    # Wrong-profile revision rejected (409)
    wrong_rev = [x["review_revision"] for x in c.get("/admin/recruiters", headers=hdr(u["admin"])).json()["data"] if x["recruiter_id"] == p["rec"].recruiter_id][0]
    assert c.put(f"/admin/approve-recruiter/{new_rid}", json={"review_revision": wrong_rev}, headers=hdr(u["admin"])).status_code == 409

    # Material change after review -> old revision rejected (409) on BOTH approve and reject
    assert c.put("/recruiter/profile", json={"company_name": "Fresh Changed Co"}, headers=hdr(u["rec_new"])).status_code == 200
    assert c.put(f"/admin/approve-recruiter/{new_rid}", json={"review_revision": fresh_rev}, headers=hdr(u["admin"])).status_code == 409
    assert c.put(f"/admin/reject-recruiter/{new_rid}", json={"review_revision": fresh_rev}, headers=hdr(u["admin"])).status_code == 409

    # Refreshed revision succeeds
    fresh_rev_2 = [x["review_revision"] for x in c.get("/admin/pending-recruiters", headers=hdr(u["admin"])).json()["data"] if x["recruiter_id"] == new_rid][0]
    assert c.put(f"/admin/approve-recruiter/{new_rid}", json={"review_revision": fresh_rev_2}, headers=hdr(u["admin"])).status_code == 200

    # 3. Strict naive timestamp contract (rejects offsets, Z, T, seconds, past)
    job = Job(recruiter_id=p["rec"].recruiter_id, title="Guard Role", status=1)
    db.add(job)
    db.commit()
    app_tz = Application(applicant_id=p["ap1"].applicant_id, job_id=job.job_id, ats_score=80.0, eligibility_status=1)
    db.add(app_tz)
    db.commit()

    for bad_time in ("2027-09-15T14:30:00Z", "2027-09-15 14:30+05:30", "2027-09-15 14:30:00", "2020-01-01 09:00", "2027-02-30 10:00"):
        assert c.post(f"/interview/schedule/{app_tz.application_id}", json={"scheduled_time": bad_time}, headers=hdr(u["rec"])).status_code == 400
        assert c.post("/recruiter/interview/schedule", json={"application_id": app_tz.application_id, "scheduled_time": bad_time}, headers=hdr(u["rec"])).status_code == 400

    # 4. Authoritative latest_interview_id disagrees with highest interview_id
    iv_newer_created = Interview(application_id=app_tz.application_id, meeting_link="https://meet.jit.si/new_c", scheduled_time=datetime(2028, 12, 20, 10, 0), status="scheduled", decision="pending", created_at=datetime(2026, 12, 20, 10, 0))
    iv_older_created = Interview(application_id=app_tz.application_id, meeting_link="https://meet.jit.si/old_c", scheduled_time=datetime(2027, 3, 10, 10, 0), status="cancelled", decision="pending", created_at=datetime(2026, 12, 10, 10, 0))
    db.add_all([iv_newer_created, iv_older_created])
    db.commit()
    assert iv_older_created.interview_id > iv_newer_created.interview_id

    resp_apps = c.get(f"/recruiter/applicants/{job.job_id}", params={"filter": "all"}, headers=hdr(u["rec"])).json()["data"]
    assert resp_apps["interview_timezone"].startswith("UTC")
    row = [x for x in resp_apps["applicants"] if x["application_id"] == app_tz.application_id][0]
    assert row["latest_interview_id"] == iv_newer_created.interview_id

    # Stale expected_interview_id, stale time, missing freshness, no-op -> rejected with 0 audits
    assert c.post("/recruiter/interview/reschedule", json={"application_id": app_tz.application_id, "scheduled_time": "2029-01-01 10:00"}, headers=hdr(u["rec"])).status_code == 422
    assert c.post("/recruiter/interview/reschedule", json={"application_id": app_tz.application_id, "expected_interview_id": iv_older_created.interview_id, "expected_scheduled_time": "2027-03-10 10:00", "scheduled_time": "2029-01-01 10:00"}, headers=hdr(u["rec"])).status_code == 409
    assert c.post("/recruiter/interview/reschedule", json={"application_id": app_tz.application_id, "expected_interview_id": iv_newer_created.interview_id, "expected_scheduled_time": "2028-12-20 09:00", "scheduled_time": "2029-01-01 10:00"}, headers=hdr(u["rec"])).status_code == 409
    assert c.post("/recruiter/interview/reschedule", json={"application_id": app_tz.application_id, "expected_interview_id": iv_newer_created.interview_id, "expected_scheduled_time": "2028-12-20 10:00", "scheduled_time": "2028-12-20 10:00"}, headers=hdr(u["rec"])).status_code == 400
    assert db.query(AuditLog).filter(AuditLog.application_id == app_tz.application_id).count() == 0

    # Valid reschedule writes atomic audit log
    assert c.post("/recruiter/interview/reschedule", json={"application_id": app_tz.application_id, "expected_interview_id": iv_newer_created.interview_id, "expected_scheduled_time": "2028-12-20 10:00", "scheduled_time": "2029-01-05 11:00"}, headers=hdr(u["rec"])).status_code == 200
    assert db.query(AuditLog).filter(AuditLog.application_id == app_tz.application_id, AuditLog.decision == "interview_rescheduled").count() == 1

    # 5. Premature final decision blocked on future interview (canonical & legacy)
    assert c.post(f"/interview/result/{app_tz.application_id}", json={"decision": "selected"}, headers=hdr(u["rec"])).status_code == 409
    assert c.post("/recruiter/interview/result", json={"application_id": app_tz.application_id, "decision": "rejected"}, headers=hdr(u["rec"])).status_code == 409

    # 6. Post-commit notification isolation + zero post-commit db.refresh on schedule
    app_notif = Application(applicant_id=p["ap2"].applicant_id, job_id=job.job_id, ats_score=80.0, eligibility_status=1)
    db.add(app_notif)
    db.commit()
    with patch("app.routes.interview.generate_interview_questions", return_value=["Q1"]), patch(
        "app.services.notification_service.Notification", side_effect=RuntimeError("NOTIF_DOWN")
    ), patch.object(db, "refresh", side_effect=AssertionError("db.refresh should not run after commit")):
        r_sched = c.post(f"/interview/schedule/{app_notif.application_id}", json={"scheduled_time": "2028-05-05 10:00"}, headers=hdr(u["rec"]))
    assert r_sched.status_code == 200
    assert r_sched.json()["interview_id"] > 0

    # Completed-pending guard stays 409 on both result endpoints
    iv_comp = db.query(Interview).filter(Interview.interview_id == r_sched.json()["interview_id"]).first()
    iv_comp.scheduled_time = datetime.now().replace(second=0, microsecond=0) - timedelta(hours=1)
    iv_comp.status = "completed"
    iv_comp.decision = "pending"
    db.commit()
    assert c.post(f"/interview/result/{app_notif.application_id}", json={"decision": "selected"}, headers=hdr(u["rec"])).status_code == 409
    assert c.post("/recruiter/interview/result", json={"application_id": app_notif.application_id, "decision": "rejected"}, headers=hdr(u["rec"])).status_code == 409


def test_step10b_unknown_legacy_job_status_reports_unknown(recruiter_env):
    """Unknown legacy job status integers must serialize as 'Unknown', never 'Pending Approval'."""
    from app.models.job import Job

    c, db, hdr, u, p = (
        recruiter_env["client"],
        recruiter_env["db"],
        recruiter_env["hdr"],
        recruiter_env["users"],
        recruiter_env["profiles"],
    )
    legacy_job = Job(
        recruiter_id=p["rec"].recruiter_id,
        title="Legacy Status Role",
        description="Old job row",
        required_skills="Python",
        status=9,
    )
    db.add(legacy_job)
    db.commit()

    jobs = c.get("/recruiter/jobs", headers=hdr(u["rec"])).json()["data"]
    matched = [j for j in jobs if j["job_id"] == legacy_job.job_id]
    assert len(matched) == 1
    assert matched[0]["status"] == "Unknown"

    dash = c.get("/recruiter/dashboard", headers=hdr(u["rec"])).json()
    assert dash["job_status_counts"].get("Unknown") == 1
    assert sum(dash["job_status_counts"].values()) == dash["total_jobs_posted"]
