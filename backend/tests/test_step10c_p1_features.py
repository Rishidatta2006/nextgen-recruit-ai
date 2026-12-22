"""
Focused isolated regression tests for Step 10C P1 features:
  1. Superadmin-only GET /exam/sessions listing (excludes private accommodation reasons)
  2. Recruiter job closure (Approved -> Closed, ownership, duplicate 409, blocks new applications, preserves historical)
  3. Notification ownership & mark-as-read isolation
  4. Authenticated resume download (applicant + job-owning recruiter, traversal/non-PDF/missing blocked, attachment + no-store)
  5. Legacy nullable education/experience loaded safely via GET /applicant/profile while create/update remain validated

Uses isolated in-memory SQLite and tmp_path only. Never contacts MySQL or external services.
"""

import os
import secrets
import sys
from datetime import datetime, timedelta
from pathlib import Path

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

from app.config import ats_config  # noqa: E402
from app.database import Base, get_db  # noqa: E402
from app.exam_database import ExamBase, get_exam_db  # noqa: E402
from app.models.applicant import ApplicantProfile  # noqa: E402
from app.models.application import Application  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.exam import ExamSession, ExamStatus  # noqa: E402
from app.models.job import Job  # noqa: E402
from app.models.notification import Notification  # noqa: E402
from app.models.recruiter import RecruiterProfile  # noqa: E402
from app.models.user import User  # noqa: E402
from app.routes import applicant, exam, notification, recruiter  # noqa: E402
from app.utils.security import create_access_token, hash_password  # noqa: E402


@pytest.fixture
def p1_env(tmp_path, monkeypatch):
    storage_dir = tmp_path / "resumes"
    storage_dir.mkdir()
    monkeypatch.setattr(ats_config, "RESUME_STORAGE_DIR", str(storage_dir))

    h_engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    e_engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    HLocal = sessionmaker(autocommit=False, autoflush=False, bind=h_engine)
    ELocal = sessionmaker(autocommit=False, autoflush=False, bind=e_engine)
    Base.metadata.create_all(bind=h_engine)
    ExamBase.metadata.create_all(bind=e_engine)

    def _get_db():
        s = HLocal()
        try:
            yield s
        finally:
            s.close()

    def _get_exam_db():
        s = ELocal()
        try:
            yield s
        finally:
            s.close()

    app = FastAPI()
    app.include_router(exam.router)
    app.include_router(recruiter.router)
    app.include_router(applicant.router)
    app.include_router(notification.router)
    app.dependency_overrides[get_db] = _get_db
    app.dependency_overrides[get_exam_db] = _get_exam_db
    client = TestClient(app)

    db = HLocal()
    admin = User(name="Admin", email="adm@example.test", password=hash_password("pw"), role="superadmin", email_verified=True)
    rec1 = User(name="Rec 1", email="r1@example.test", password=hash_password("pw"), role="recruiter", email_verified=True)
    rec2 = User(name="Rec 2", email="r2@example.test", password=hash_password("pw"), role="recruiter", email_verified=True)
    app1 = User(name="App 1", email="a1@example.test", password=hash_password("pw"), role="applicant", email_verified=True)
    app2 = User(name="App 2", email="a2@example.test", password=hash_password("pw"), role="applicant", email_verified=True)
    db.add_all([admin, rec1, rec2, app1, app2])
    db.commit()

    rp1 = RecruiterProfile(user_id=rec1.user_id, company_name="Co 1", verification_status=1)
    rp2 = RecruiterProfile(user_id=rec2.user_id, company_name="Co 2", verification_status=1)
    ap1 = ApplicantProfile(user_id=app1.user_id, education=None, skills="Python", experience=None)
    ap2 = ApplicantProfile(user_id=app2.user_id, education="BS", skills="Java", experience="1y")
    db.add_all([rp1, rp2, ap1, ap2])
    db.commit()

    job1 = Job(recruiter_id=rp1.recruiter_id, title="Role 1", description="D", required_skills="Python", status=1)
    job_pending = Job(recruiter_id=rp1.recruiter_id, title="Pending Role", description="D", required_skills="Python", status=0)
    db.add_all([job1, job_pending])
    db.commit()

    application = Application(applicant_id=ap1.applicant_id, job_id=job1.job_id, ats_score=75.0, eligibility_status=1)
    db.add(application)
    db.commit()

    def _hdr(u: User) -> dict[str, str]:
        return {"Authorization": f"Bearer {create_access_token({'user_id': u.user_id, 'role': u.role})}"}

    yield {
        "client": client,
        "db": db,
        "hdr": _hdr,
        "storage": storage_dir,
        "outside": tmp_path / "secret.pdf",
        "users": {"admin": admin, "rec1": rec1, "rec2": rec2, "app1": app1, "app2": app2},
        "profiles": {"rp1": rp1, "rp2": rp2, "ap1": ap1, "ap2": ap2},
        "job1": job1,
        "job_pending": job_pending,
        "application": application,
    }
    db.close()
    h_engine.dispose()
    e_engine.dispose()


def test_superadmin_exam_sessions_listing_and_privacy(p1_env):
    c, db, hdr, u, a = p1_env["client"], p1_env["db"], p1_env["hdr"], p1_env["users"], p1_env["application"]
    es = ExamSession(
        application_id=a.application_id,
        status=ExamStatus.expired,
        assessment_phase="mcq",
        expires_at=datetime.utcnow() - timedelta(minutes=10),
        extra_time_minutes=15,
    )
    db.add(es)
    db.commit()

    # Non-superadmins denied
    assert c.get("/exam/sessions", headers=hdr(u["rec1"])).status_code == 403
    assert c.get("/exam/sessions", headers=hdr(u["app1"])).status_code == 403

    # Extend with private reason -> listing must NOT expose reason
    ext = c.post(
        f"/exam/{es.exam_id}/extend-deadline",
        json={"minutes": 20, "reason": "Private medical accommodation note", "is_accommodation": True},
        headers=hdr(u["admin"]),
    )
    assert ext.status_code == 200

    res = c.get("/exam/sessions", headers=hdr(u["admin"]))
    assert res.status_code == 200
    body = res.json()
    assert len(body["data"]) == 1
    row = body["data"][0]
    assert row["exam_id"] == es.exam_id
    assert row["status"] == "in_progress"
    assert row["extra_time_minutes"] == 35
    assert "reason" not in row
    assert "Private medical" not in str(body)


def test_recruiter_job_close_guards_and_blocks_new_applies(p1_env):
    c, db, hdr, u, j1, jp, a = (
        p1_env["client"], p1_env["db"], p1_env["hdr"], p1_env["users"],
        p1_env["job1"], p1_env["job_pending"], p1_env["application"],
    )
    # Wrong role / non-owner / pending job blocked
    assert c.put(f"/recruiter/jobs/{j1.job_id}/close", headers=hdr(u["app1"])).status_code == 403
    assert c.put(f"/recruiter/jobs/{j1.job_id}/close", headers=hdr(u["rec2"])).status_code == 403
    assert c.put(f"/recruiter/jobs/{jp.job_id}/close", headers=hdr(u["rec1"])).status_code == 409

    # Owner closes approved job -> 200; duplicate close -> 409
    assert c.put(f"/recruiter/jobs/{j1.job_id}/close", headers=hdr(u["rec1"])).status_code == 200
    assert c.put(f"/recruiter/jobs/{j1.job_id}/close", headers=hdr(u["rec1"])).status_code == 409

    # No fabricated application-level AuditLog created for job closure
    assert db.query(AuditLog).filter(AuditLog.application_id == a.application_id).count() == 0

    # New application to closed job blocked; existing application preserved
    assert c.post(f"/applicant/apply/{j1.job_id}", headers=hdr(u["app2"])).status_code == 400
    assert db.query(Application).filter(Application.application_id == a.application_id).count() == 1


def test_notifications_ownership_and_isolation(p1_env):
    c, db, hdr, u = p1_env["client"], p1_env["db"], p1_env["hdr"], p1_env["users"]
    n1 = Notification(user_id=u["app1"].user_id, message="App1 update", is_read=False)
    n2 = Notification(user_id=u["app2"].user_id, message="App2 secret", is_read=False)
    db.add_all([n1, n2])
    db.commit()

    r1 = c.get("/notifications", headers=hdr(u["app1"])).json()
    assert r1["unread_count"] == 1
    assert [n["message"] for n in r1["notifications"]] == ["App1 update"]

    # Cross-user mark-read blocked (403)
    assert c.put(f"/notifications/{n2.notification_id}/read", headers=hdr(u["app1"])).status_code == 403
    assert c.put(f"/notifications/{n1.notification_id}/read", headers=hdr(u["app1"])).status_code == 200
    assert c.get("/notifications", headers=hdr(u["app1"])).json()["unread_count"] == 0


def test_authenticated_resume_download_containment_and_auth(p1_env):
    c, db, hdr, u, p, a, storage, outside = (
        p1_env["client"], p1_env["db"], p1_env["hdr"], p1_env["users"],
        p1_env["profiles"], p1_env["application"], p1_env["storage"], p1_env["outside"],
    )
    valid_pdf = storage / f"{p['ap1'].applicant_id}_resume.pdf"
    valid_pdf.write_bytes(b"%PDF-1.4\nSynthetic PDF bytes\n")
    p["ap1"].resume_path = str(valid_pdf)
    db.commit()

    # Applicant downloads own resume with attachment + no-store
    r_own = c.get("/applicant/resume", headers=hdr(u["app1"]))
    assert r_own.status_code == 200
    assert r_own.headers["content-type"] == "application/pdf"
    assert "attachment" in r_own.headers["content-disposition"]
    assert r_own.headers["cache-control"] == "no-store"
    assert r_own.content.startswith(b"%PDF")

    # Job-owning recruiter downloads candidate resume; unrelated recruiter/applicant blocked
    assert c.get(f"/recruiter/applications/{a.application_id}/resume", headers=hdr(u["rec1"])).status_code == 200
    assert c.get(f"/recruiter/applications/{a.application_id}/resume", headers=hdr(u["rec2"])).status_code == 403
    assert c.get(f"/recruiter/applications/{a.application_id}/resume", headers=hdr(u["app1"])).status_code == 403
    assert c.get("/applicant/resume", headers=hdr(u["rec1"])).status_code == 403

    # Path outside storage root blocked (404, no path leaked)
    outside.write_bytes(b"%PDF-1.4\nOutside secret\n")
    p["ap1"].resume_path = str(outside)
    db.commit()
    r_esc = c.get("/applicant/resume", headers=hdr(u["app1"]))
    assert r_esc.status_code == 404
    assert str(outside) not in r_esc.text

    # Non-PDF magic bytes blocked (400)
    bad_pdf = storage / f"{p['ap1'].applicant_id}_resume.pdf"
    bad_pdf.write_bytes(b"NOT_A_PDF")
    p["ap1"].resume_path = str(bad_pdf)
    db.commit()
    assert c.get("/applicant/resume", headers=hdr(u["app1"])).status_code == 400


def test_legacy_nullable_profile_loads_safely_and_validates_updates(p1_env):
    c, hdr, u = p1_env["client"], p1_env["hdr"], p1_env["users"]
    prof = c.get("/applicant/profile", headers=hdr(u["app1"]))
    assert prof.status_code == 200
    data = prof.json()["data"]
    assert data["education"] is None
    assert data["experience"] is None
    assert data["skills"] == "Python"

    # Empty string update still rejected by strict validation
    bad = c.put("/applicant/profile", json={"education": "   "}, headers=hdr(u["app1"]))
    assert bad.status_code in (400, 422)

    # Candidate can complete missing fields honestly
    ok = c.put("/applicant/profile", json={"education": "B.Tech CS", "experience": "2 years"}, headers=hdr(u["app1"]))
    assert ok.status_code == 200
    updated = c.get("/applicant/profile", headers=hdr(u["app1"])).json()["data"]
    assert updated["education"] == "B.Tech CS"
    assert updated["experience"] == "2 years"
