"""
Isolated applicant portal backend regression tests for Step 6B-1.

Safety guarantees:
  - Never imports app.main (no startup create_all / ALTER TABLE on real DBs).
  - Never reads .env or connects to MySQL, Redis, Ollama, SMTP, or HuggingFace.
  - Uses synthetic DATABASE_URL / EXAM_DATABASE_URL / SECRET_KEY before imports.
  - Uses isolated in-memory SQLite (StaticPool) and temporary resume directories.
  - Uses real passlib pbkdf2_sha256 hashing and real HS256 JWT validation.
  - Verifies eager ML imports are removed (numpy / sentence_transformers not loaded).
"""

import asyncio
import io
import json
import os
import secrets
import subprocess
import sys
import tempfile
from datetime import date, datetime, timedelta, timezone
from unittest.mock import patch

import pytest
from fastapi import FastAPI, UploadFile
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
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
def portal_env(tmp_path, monkeypatch):
    from app.config import ats_config
    from app.database import Base, get_db
    from app.models.applicant import ApplicantProfile
    from app.models.application import Application
    from app.models.exam import ExamSession
    from app.models.interview import Interview
    from app.models.job import Job
    from app.models.recruiter import RecruiterProfile
    from app.models.result import ExamResult
    from app.models.user import User
    from app.routes import applicant, auth, interview, job
    from app.utils.security import create_access_token, hash_password

    resume_dir = tmp_path / "resumes"
    resume_dir.mkdir(parents=True, exist_ok=True)
    monkeypatch.setattr(ats_config, "RESUME_STORAGE_DIR", str(resume_dir))

    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Session = sessionmaker(bind=engine)
    Base.metadata.create_all(bind=engine)
    db = Session()

    def _mk_user(name, email, role):
        u = User(
            name=name,
            email=email,
            password=hash_password("TestPass1!"),
            role=role,
            email_verified=True,
        )
        db.add(u)
        db.commit()
        db.refresh(u)
        return u

    app_new = _mk_user("New Applicant", "new.app@example.com", "applicant")
    app_other = _mk_user("Other Applicant", "other.app@example.com", "applicant")
    rec_user = _mk_user("Rec One", "rec1@example.com", "recruiter")

    rec_profile = RecruiterProfile(
        user_id=rec_user.user_id,
        company_name="Acme Corp",
        verification_status=1,
    )
    db.add(rec_profile)
    db.commit()
    db.refresh(rec_profile)

    app = FastAPI()
    app.include_router(auth.router)
    app.include_router(applicant.router)
    app.include_router(job.router)
    app.include_router(interview.router)

    def _get_db():
        yield db

    app.dependency_overrides[get_db] = _get_db

    def _hdr(user):
        tok = create_access_token({"user_id": user.user_id, "role": user.role})
        return {"Authorization": f"Bearer {tok}"}

    yield {
        "client": TestClient(app),
        "db": db,
        "Session": Session,
        "resume_dir": resume_dir,
        "hdr": _hdr,
        "users": {"new": app_new, "other": app_other, "rec": rec_user},
        "rec_profile": rec_profile,
        "models": {
            "User": User,
            "ApplicantProfile": ApplicantProfile,
            "Application": Application,
            "Job": Job,
            "Interview": Interview,
            "ExamSession": ExamSession,
            "ExamResult": ExamResult,
        },
    }

    db.close()
    engine.dispose()


def _create_job(db, Job, recruiter_id, title="Backend Engineer", status=1, last_date=None,
                location="Bengaluru", job_type="Full-time", skills="Python,FastAPI",
                experience="2+ years", level="Intermediate"):
    j = Job(
        recruiter_id=recruiter_id,
        title=title,
        description="Build reliable services.",
        required_skills=skills,
        required_skill_level=level,
        experience_required=experience,
        salary="12 LPA",
        location=location,
        job_type=job_type,
        last_date=last_date,
        status=status,
    )
    db.add(j)
    db.commit()
    db.refresh(j)
    return j


def test_applicant_router_imports_without_ml_stack():
    """I. Actual applicant router & embed helpers import cleanly in a fresh process with no ML stack."""
    env = os.environ.copy()
    env["DATABASE_URL"] = "mysql+pymysql://unused:unused@127.0.0.1:1/unused_primary"
    env["EXAM_DATABASE_URL"] = "mysql+pymysql://unused:unused@127.0.0.1:1/unused_exam"
    env["SECRET_KEY"] = secrets.token_urlsafe(48)
    env["ENVIRONMENT"] = "testing"
    env["PYTHONPATH"] = BACKEND_DIR
    proc = subprocess.run(
        [
            sys.executable,
            "-c",
            (
                "import sys; "
                "from app.routes import applicant, job, interview; "
                "from app.ml import embed, model_loader; "
                "assert embed._model is None and model_loader.model is None; "
                "sentinel = object(); "
                "embed._model = sentinel; "
                "assert model_loader.model is sentinel; "
                "embed._model = None; "
                "assert model_loader.model is None; "
                "assert not any(m in sys.modules for m in ('numpy','torch','sentence_transformers','pdfplumber'))"
            ),
        ],
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 0, f"Fresh import failed: {proc.stderr}"


def test_profile_lifecycle_and_dashboard_zeros(portal_env):
    """A & B. No profile initially, create, duplicate reject, update, wrong role, zero dashboard."""
    c, hdr, u = portal_env["client"], portal_env["hdr"], portal_env["users"]

    # Newly registered applicant has no profile and zero dashboard stats
    r_prof = c.get("/applicant/profile", headers=hdr(u["new"]))
    assert r_prof.status_code == 200 and r_prof.json() == {"success": True, "data": None}

    r_dash = c.get("/applicant/dashboard", headers=hdr(u["new"]))
    assert r_dash.status_code == 200
    assert r_dash.json()["data"]["applications_submitted"] == 0
    assert r_dash.json()["data"]["shortlisted"] == 0
    assert r_dash.json()["data"]["interviews_scheduled"] == 0

    # Wrong-role rejected
    assert c.get("/applicant/profile", headers=hdr(u["rec"])).status_code == 403
    assert c.get("/applicant/dashboard", headers=hdr(u["rec"])).status_code == 403

    # Create
    payload = {
        "education": "B.Tech CS",
        "skills": "Python, React",
        "certifications": "AWS CCP",
        "experience": "2 years",
    }
    assert c.post("/applicant/profile", json=payload, headers=hdr(u["new"])).status_code == 200
    # Duplicate create rejected
    assert c.post("/applicant/profile", json=payload, headers=hdr(u["new"])).status_code == 400
    # Update
    assert c.put("/applicant/profile", json={"skills": "Python, FastAPI"}, headers=hdr(u["new"])).status_code == 200
    updated = c.get("/applicant/profile", headers=hdr(u["new"])).json()["data"]
    assert updated["skills"] == "Python, FastAPI"
    assert updated["education"] == "B.Tech CS"


def test_resume_upload_validation_replacement_and_bounded_read(portal_env):
    """C. Valid PDF, invalid ext/magic/empty/oversized/exact boundary, rollback preserves old file, bounded read."""
    c, db, hdr, u = portal_env["client"], portal_env["db"], portal_env["hdr"], portal_env["users"]
    resume_dir = portal_env["resume_dir"]
    max_bytes = 5 * 1024 * 1024

    # Wrong role & no profile
    pdf_ok = b"%PDF-1.4\n%synthetic\n"
    assert c.post(
        "/applicant/upload-resume",
        files={"file": ("cv.pdf", pdf_ok, "application/pdf")},
        headers=hdr(u["rec"]),
    ).status_code == 403
    assert c.post(
        "/applicant/upload-resume",
        files={"file": ("cv.pdf", pdf_ok, "application/pdf")},
        headers=hdr(u["new"]),
    ).status_code == 400

    # Create profile
    c.post(
        "/applicant/profile",
        json={"education": "B.Tech", "skills": "Python", "experience": "1 year"},
        headers=hdr(u["new"]),
    )

    # Invalid extension, spoofed signature, empty file
    assert c.post(
        "/applicant/upload-resume",
        files={"file": ("cv.docx", b"PK\x03\x04fake", "application/octet-stream")},
        headers=hdr(u["new"]),
    ).status_code == 400
    assert c.post(
        "/applicant/upload-resume",
        files={"file": ("spoof.pdf", b"MZ\x90\x00notpdf", "application/pdf")},
        headers=hdr(u["new"]),
    ).status_code == 400
    assert c.post(
        "/applicant/upload-resume",
        files={"file": ("empty.pdf", b"", "application/pdf")},
        headers=hdr(u["new"]),
    ).status_code == 400

    # Valid upload
    r_ok = c.post(
        "/applicant/upload-resume",
        files={"file": ("alice_secret_name.pdf", pdf_ok, "application/pdf")},
        headers=hdr(u["new"]),
    )
    assert r_ok.status_code == 200
    saved_path = r_ok.json()["data"]["resume_path"]
    assert os.path.isfile(saved_path)
    assert open(saved_path, "rb").read() == pdf_ok

    # Exact 5 MiB boundary succeeds
    exact_5mb = b"%PDF-1.4\n" + (b"0" * (max_bytes - len(b"%PDF-1.4\n")))
    assert len(exact_5mb) == max_bytes
    assert c.post(
        "/applicant/upload-resume",
        files={"file": ("boundary.pdf", exact_5mb, "application/pdf")},
        headers=hdr(u["new"]),
    ).status_code == 200

    # Oversized (5 MiB + 1) rejected and preserves existing valid file
    over_5mb = b"%PDF-1.4\n" + (b"1" * (max_bytes + 1 - len(b"%PDF-1.4\n")))
    assert c.post(
        "/applicant/upload-resume",
        files={"file": ("huge.pdf", over_5mb, "application/pdf")},
        headers=hdr(u["new"]),
    ).status_code == 400
    assert open(saved_path, "rb").read() == exact_5mb

    # Failed DB commit restores previous valid file and leaves no temp/bak files
    replacement_pdf = b"%PDF-1.4\n%new-version\n"
    with patch.object(db, "commit", side_effect=RuntimeError("simulated commit failure")):
        r_fail = c.post(
            "/applicant/upload-resume",
            files={"file": ("replace.pdf", replacement_pdf, "application/pdf")},
            headers=hdr(u["new"]),
        )
    assert r_fail.status_code == 500
    assert open(saved_path, "rb").read() == exact_5mb
    leftovers = [f.name for f in resume_dir.iterdir() if f.name.endswith((".tmp", ".bak"))]
    assert leftovers == []

    # Verify validate_upload_file reads at most max_bytes + 1 bytes
    from app.utils.file_validation import validate_upload_file
    from fastapi import HTTPException

    class CountingStream:
        def __init__(self, total):
            self.total = total
            self.read_bytes = 0

        async def read(self, size=-1):
            assert size > 0, "Expected bounded chunk read"
            remaining = self.total - self.read_bytes
            n = min(size, remaining)
            self.read_bytes += n
            return b"%PDF" + (b"x" * max(0, n - 4)) if self.read_bytes == n else b"x" * n

        async def seek(self, pos):
            return pos

    fake_file = CountingStream(max_bytes + 5 * 1024 * 1024)  # 10 MiB virtual stream
    fake_upload = type("FakeUpload", (), {"filename": "big.pdf", "read": fake_file.read, "seek": fake_file.seek})()
    with pytest.raises(HTTPException) as exc_info:
        asyncio.run(validate_upload_file(fake_upload, allowed_types={"pdf"}, max_mb=5.0))
    assert exc_info.value.status_code == 400
    assert fake_file.read_bytes == max_bytes + 1


def test_approved_jobs_deadline_filters_and_skill_level(portal_env):
    """D. Empty list, approved vs unapproved, expired excluded, deadline boundary today included, no deadline included."""
    c, db, hdr, u = portal_env["client"], portal_env["db"], portal_env["hdr"], portal_env["users"]
    Job = portal_env["models"]["Job"]
    rec_id = portal_env["rec_profile"].recruiter_id
    today = date.today()

    assert c.get("/jobs/approved").json() == {"success": True, "data": []}
    assert c.get("/applicant/dashboard", headers=hdr(u["new"])).json()["data"]["available_jobs"] == 0

    j_open = _create_job(db, Job, rec_id, title="Open Today", last_date=today, level="Advanced")
    j_none = _create_job(db, Job, rec_id, title="No Deadline", last_date=None, location="Remote", job_type="Contract")
    _create_job(db, Job, rec_id, title="Expired Yesterday", last_date=today - timedelta(days=1))
    _create_job(db, Job, rec_id, title="Pending Job", status=0, last_date=today + timedelta(days=10))

    resp = c.get("/jobs/approved")
    assert resp.status_code == 200
    items = resp.json()["data"]
    titles = {item["title"] for item in items}
    assert titles == {"Open Today", "No Deadline"}
    assert c.get("/applicant/dashboard", headers=hdr(u["new"])).json()["data"]["available_jobs"] == len(items)
    by_id = {item["job_id"]: item for item in items}
    assert by_id[j_open.job_id]["required_skill_level"] == "Advanced"
    assert by_id[j_none.job_id]["required_skill_level"] == "Intermediate"

    # Existing filters continue working
    filtered = c.get("/jobs/approved", params={"location": "Remote", "job_type": "Contract"}).json()["data"]
    assert [j["job_id"] for j in filtered] == [j_none.job_id]


def test_apply_rules_optional_resume_and_ml_failure_stays_pending(portal_env):
    """E & F. Apply rules, optional resume, expired rejected, ML unavailable leaves Pending (not Rejected)."""
    c, db, hdr, u = portal_env["client"], portal_env["db"], portal_env["hdr"], portal_env["users"]
    Job = portal_env["models"]["Job"]
    Application = portal_env["models"]["Application"]
    rec_id = portal_env["rec_profile"].recruiter_id
    today = date.today()

    j_active = _create_job(db, Job, rec_id, title="Active Role", last_date=today + timedelta(days=5))
    j_expired = _create_job(db, Job, rec_id, title="Past Role", last_date=today - timedelta(days=1))
    j_pending = _create_job(db, Job, rec_id, title="Unapproved", status=0)

    # No profile -> 400
    assert c.post(f"/applicant/apply/{j_active.job_id}", headers=hdr(u["new"])).status_code == 400

    # Create profile WITHOUT uploading resume (optional resume preserved!)
    c.post(
        "/applicant/profile",
        json={"education": "B.Sc", "skills": "Python", "experience": "1 year"},
        headers=hdr(u["new"]),
    )

    assert c.post("/applicant/apply/99999", headers=hdr(u["new"])).status_code == 404
    assert c.post(f"/applicant/apply/{j_pending.job_id}", headers=hdr(u["new"])).status_code == 400
    assert c.post(f"/applicant/apply/{j_expired.job_id}", headers=hdr(u["new"])).status_code == 400

    # Mock background ATS session to isolated SQLite and simulate missing ML dependency
    with (
        patch("app.database.SessionLocal", side_effect=lambda: portal_env["Session"]()),
        patch(
            "app.services.ats_service.embed",
            side_effect=RuntimeError("ATS embedding dependencies are not available in this environment."),
        ),
    ):
        r_apply = c.post(f"/applicant/apply/{j_active.job_id}", headers=hdr(u["new"]))
    assert r_apply.status_code == 200
    app_id = r_apply.json()["data"]["application_id"]

    # Duplicate apply -> 400
    assert c.post(f"/applicant/apply/{j_active.job_id}", headers=hdr(u["new"])).status_code == 400

    # Check application history: ML missing/unavailable left it Pending (eligibility_status=0), NOT Rejected!
    apps = c.get("/applicant/applications", headers=hdr(u["new"])).json()["data"]
    assert len(apps) == 1
    row = apps[0]
    assert row["application_id"] == app_id
    assert row["job_id"] == j_active.job_id
    assert row["eligibility_status"] == 0
    assert row["ats_score"] == 0.0
    assert row["status"] == "Pending"
    assert row["interview_scheduled"] is False

    # Other applicant cannot see new applicant's application
    assert c.get("/applicant/applications", headers=hdr(u["other"])).json()["data"] == []

    # Verify genuinely evaluated zero score (eligibility_status=2) differs from pending (0)
    db_app = db.query(Application).filter(Application.application_id == app_id).first()
    db_app.eligibility_status = 2
    db_app.ats_score = 0.0
    db.commit()
    eval_row = c.get("/applicant/applications", headers=hdr(u["new"])).json()["data"][0]
    assert eval_row["eligibility_status"] == 2
    assert eval_row["status"] == "Rejected"


def test_latest_interview_selection_and_tie_breaking(portal_env):
    """G. Cancelled-then-rescheduled, completed/cancelled latest, equal-timestamp tie-breaking, ownership."""
    c, db, hdr, u = portal_env["client"], portal_env["db"], portal_env["hdr"], portal_env["users"]
    Job = portal_env["models"]["Job"]
    Application = portal_env["models"]["Application"]
    ApplicantProfile = portal_env["models"]["ApplicantProfile"]
    Interview = portal_env["models"]["Interview"]
    rec_id = portal_env["rec_profile"].recruiter_id

    c.post(
        "/applicant/profile",
        json={"education": "B.Tech", "skills": "Python", "experience": "2 years"},
        headers=hdr(u["new"]),
    )
    prof = db.query(ApplicantProfile).filter(ApplicantProfile.user_id == u["new"].user_id).first()
    j = _create_job(db, Job, rec_id, title="Platform Engineer")

    a = Application(applicant_id=prof.applicant_id, job_id=j.job_id, ats_score=80.0, eligibility_status=1)
    db.add(a)
    db.commit()
    db.refresh(a)

    same_ts = datetime(2026, 6, 1, 10, 0, 0)
    # Historical cancelled interview (lower interview_id)
    iv1 = Interview(
        application_id=a.application_id,
        meeting_link="https://meet.jit.si/old-cancelled",
        scheduled_time=same_ts,
        status="cancelled",
        created_at=same_ts,
    )
    # Newer scheduled interview with EQUAL created_at (higher interview_id tie-breaker!)
    iv2 = Interview(
        application_id=a.application_id,
        meeting_link="https://meet.jit.si/new-scheduled",
        scheduled_time=same_ts + timedelta(days=1),
        status="scheduled",
        created_at=same_ts,
    )
    db.add_all([iv1, iv2])
    db.commit()
    db.refresh(iv2)

    ivs = c.get("/applicant/interviews", headers=hdr(u["new"])).json()["data"]
    assert len(ivs) == 1
    assert ivs[0]["interview_id"] == iv2.interview_id
    assert ivs[0]["status"] == "scheduled"
    assert ivs[0]["decision"] is None

    single = c.get(f"/interview/my-interview/{a.application_id}", headers=hdr(u["new"])).json()["data"]
    assert single["interview_id"] == iv2.interview_id

    # Cross-user and wrong-role blocked
    assert c.get(f"/interview/my-interview/{a.application_id}", headers=hdr(u["other"])).status_code == 403
    assert c.get(f"/interview/my-interview/{a.application_id}", headers=hdr(u["rec"])).status_code == 403
    assert c.get("/applicant/interviews", headers=hdr(u["rec"])).status_code == 403

    # Consistent dashboard + applications interview_scheduled flag
    assert c.get("/applicant/dashboard", headers=hdr(u["new"])).json()["data"]["interviews_scheduled"] == 1
    assert c.get("/applicant/applications", headers=hdr(u["new"])).json()["data"][0]["interview_scheduled"] is True

    # Add a newer scheduled interview that already carries a final decision -> must NOT count as active
    iv_decided = Interview(
        application_id=a.application_id,
        meeting_link="https://meet.jit.si/latest-decided",
        scheduled_time=same_ts + timedelta(days=2),
        status="scheduled",
        decision="selected",
        created_at=same_ts + timedelta(minutes=30),
    )
    db.add(iv_decided)
    db.commit()
    db.refresh(iv_decided)

    decided_rows = c.get("/applicant/interviews", headers=hdr(u["new"])).json()["data"]
    assert decided_rows[0]["interview_id"] == iv_decided.interview_id
    assert decided_rows[0]["decision"] == "selected"
    assert c.get("/applicant/dashboard", headers=hdr(u["new"])).json()["data"]["interviews_scheduled"] == 0
    assert c.get("/applicant/applications", headers=hdr(u["new"])).json()["data"][0]["interview_scheduled"] is False

    # Add a newer cancelled interview -> must NOT fall back to older scheduled iv2
    iv3 = Interview(
        application_id=a.application_id,
        meeting_link="https://meet.jit.si/latest-cancelled",
        scheduled_time=same_ts + timedelta(days=3),
        status="cancelled",
        created_at=same_ts + timedelta(hours=1),
    )
    db.add(iv3)
    db.commit()
    db.refresh(iv3)

    assert c.get("/applicant/interviews", headers=hdr(u["new"])).json()["data"][0]["interview_id"] == iv3.interview_id
    assert c.get("/applicant/dashboard", headers=hdr(u["new"])).json()["data"]["interviews_scheduled"] == 0
    assert c.get("/applicant/applications", headers=hdr(u["new"])).json()["data"][0]["interview_scheduled"] is False


def test_rejection_feedback_uses_latest_matched_session_and_ownership(portal_env):
    """H. Owner 200 with matched latest session/result, non-owner 403, missing 404."""
    c, db, hdr, u = portal_env["client"], portal_env["db"], portal_env["hdr"], portal_env["users"]
    Job = portal_env["models"]["Job"]
    Application = portal_env["models"]["Application"]
    ApplicantProfile = portal_env["models"]["ApplicantProfile"]
    ExamSession = portal_env["models"]["ExamSession"]
    ExamResult = portal_env["models"]["ExamResult"]
    rec_id = portal_env["rec_profile"].recruiter_id

    c.post(
        "/applicant/profile",
        json={"education": "B.Tech", "skills": "Python", "experience": "2 years"},
        headers=hdr(u["new"]),
    )
    prof = db.query(ApplicantProfile).filter(ApplicantProfile.user_id == u["new"].user_id).first()
    j = _create_job(db, Job, rec_id, title="SRE")
    a = Application(
        applicant_id=prof.applicant_id,
        job_id=j.job_id,
        ats_score=65.0,
        eligibility_status=1,
        recruiter_decision="rejected",
        rejection_explanation_json=json.dumps({"rejection_stage": "EXAM", "main_reason": "Synthetic feedback"}),
    )
    db.add(a)
    db.commit()
    db.refresh(a)

    # Older session with score 40, newer session with NO result yet (must NOT mix old 40% with new session!)
    s1 = ExamSession(application_id=a.application_id, status="submitted")
    db.add(s1)
    db.commit()
    db.refresh(s1)
    r1 = ExamResult(exam_id=s1.exam_id, score=4, total_questions=10, percentage=40.0, status="fail", shortlisted=False)
    db.add(r1)
    db.commit()

    s2 = ExamSession(application_id=a.application_id, status="submitted")
    db.add(s2)
    db.commit()
    db.refresh(s2)

    fb = c.get(f"/applicant/application/{a.application_id}/rejection-feedback", headers=hdr(u["new"]))
    assert fb.status_code == 200
    assert fb.json()["data"]["exam_score"] is None
    assert fb.json()["data"]["rejection_explanation"]["main_reason"] == "Synthetic feedback"

    # Non-owner without profile -> 404; non-owner WITH profile -> 403; wrong role -> 403
    assert c.get(f"/applicant/application/{a.application_id}/rejection-feedback", headers=hdr(u["other"])).status_code == 404
    c.post(
        "/applicant/profile",
        json={"education": "B.Sc", "skills": "JS", "experience": "1 year"},
        headers=hdr(u["other"]),
    )
    assert c.get(f"/applicant/application/{a.application_id}/rejection-feedback", headers=hdr(u["other"])).status_code == 403
    assert c.get(f"/applicant/application/{a.application_id}/rejection-feedback", headers=hdr(u["rec"])).status_code == 403
    a_no_fb = Application(applicant_id=prof.applicant_id, job_id=j.job_id, ats_score=50.0, eligibility_status=2)
    db.add(a_no_fb)
    db.commit()
    db.refresh(a_no_fb)
    assert c.get(f"/applicant/application/{a_no_fb.application_id}/rejection-feedback", headers=hdr(u["new"])).status_code == 404


def test_risk_feedback_sanitized_at_backend_boundary_with_normalization(portal_env):
    """RISK-stage generated content is stripped in BOTH /applications and /rejection-feedback (case/whitespace/nullable)."""
    c, db, hdr, u = portal_env["client"], portal_env["db"], portal_env["hdr"], portal_env["users"]
    Job = portal_env["models"]["Job"]
    Application = portal_env["models"]["Application"]
    ApplicantProfile = portal_env["models"]["ApplicantProfile"]
    rec_id = portal_env["rec_profile"].recruiter_id

    c.post(
        "/applicant/profile",
        json={"education": "B.Tech", "skills": "Python", "experience": "2 years"},
        headers=hdr(u["new"]),
    )
    prof = db.query(ApplicantProfile).filter(ApplicantProfile.user_id == u["new"].user_id).first()
    j1 = _create_job(db, Job, rec_id, title="Role Risk Lower")
    j2 = _create_job(db, Job, rec_id, title="Role Exam Valid")
    j3 = _create_job(db, Job, rec_id, title="Role Null Stage")

    sentinels = [
        "SENTINEL_MAIN",
        "SENTINEL_DETAIL",
        "SENTINEL_MISSING",
        "SENTINEL_WEAK",
        "SENTINEL_SUGG",
        "SENTINEL_ROADMAP",
        "SENTINEL_TIP",
        "SENTINEL_REAPPLY",
        "SENTINEL_CLOSE",
    ]
    risk_payload = {
        "rejection_stage": "  risk ",
        "main_reason": "SENTINEL_MAIN",
        "detailed_reason": "SENTINEL_DETAIL",
        "missing_skills": ["SENTINEL_MISSING"],
        "weak_areas": ["SENTINEL_WEAK"],
        "improvement_suggestions": ["SENTINEL_SUGG"],
        "learning_roadmap": ["SENTINEL_ROADMAP"],
        "resume_suggestions": ["SENTINEL_TIP"],
        "reapply_advice": "SENTINEL_REAPPLY",
        "candidate_friendly_message": "SENTINEL_CLOSE",
    }
    exam_payload = {
        "rejection_stage": "exam",
        "main_reason": "Exam score below cutoff",
        "detailed_reason": "Strengthen SQL joins",
        "missing_skills": ["SQL"],
        "weak_areas": ["Window functions"],
        "improvement_suggestions": ["Practice queries"],
        "learning_roadmap": ["Week 1"],
        "resume_suggestions": ["Add DB project"],
        "reapply_advice": "Reapply in 3 months",
        "candidate_friendly_message": "Keep learning",
    }
    null_stage_payload = {
        "rejection_stage": None,
        "main_reason": "Nullable stage feedback preserved",
        "detailed_reason": "Details",
    }

    a_risk = Application(applicant_id=prof.applicant_id, job_id=j1.job_id, ats_score=0.0, eligibility_status=2, recruiter_decision="reject", rejection_explanation_json=json.dumps(risk_payload))
    a_exam = Application(applicant_id=prof.applicant_id, job_id=j2.job_id, ats_score=70.0, eligibility_status=1, recruiter_decision="reject", rejection_explanation_json=json.dumps(exam_payload))
    a_null = Application(applicant_id=prof.applicant_id, job_id=j3.job_id, ats_score=40.0, eligibility_status=2, recruiter_decision="reject", rejection_explanation_json=json.dumps(null_stage_payload))
    db.add_all([a_risk, a_exam, a_null])
    db.commit()
    for a in (a_risk, a_exam, a_null):
        db.refresh(a)

    # 1. GET /applicant/applications raw body must NOT contain any sentinel
    apps_resp = c.get("/applicant/applications", headers=hdr(u["new"]))
    assert apps_resp.status_code == 200
    for s in sentinels:
        assert s not in apps_resp.text
    by_id = {r["application_id"]: r for r in apps_resp.json()["data"]}
    assert by_id[a_risk.application_id]["rejection_stage"] == "RISK"
    assert by_id[a_risk.application_id]["has_rejection_feedback"] is True
    assert "withheld from display" in by_id[a_risk.application_id]["rejection_reason"].lower()
    assert by_id[a_exam.application_id]["rejection_reason"] == "Exam score below cutoff"
    assert by_id[a_exam.application_id]["rejection_stage"] == "EXAM"
    assert by_id[a_null.application_id]["rejection_stage"] is None
    assert by_id[a_null.application_id]["rejection_reason"] == "Nullable stage feedback preserved"

    # 2. GET /applicant/application/{id}/rejection-feedback raw body must NOT contain any sentinel
    fb_risk = c.get(f"/applicant/application/{a_risk.application_id}/rejection-feedback", headers=hdr(u["new"]))
    assert fb_risk.status_code == 200
    for s in sentinels:
        assert s not in fb_risk.text
    expl = fb_risk.json()["data"]["rejection_explanation"]
    assert expl["rejection_stage"] == "RISK"
    assert "withheld from display" in expl["main_reason"].lower()
    assert expl["detailed_reason"] == ""
    assert expl["missing_skills"] == []
    assert expl["weak_areas"] == []
    assert expl["improvement_suggestions"] == []
    assert expl["learning_roadmap"] == []
    assert expl["resume_suggestions"] == []
    assert expl["reapply_advice"] == ""
    assert expl["candidate_friendly_message"] == ""
    # Job-derived required skills remain independently preserved
    assert fb_risk.json()["data"]["required_skills"] == ["Python", "FastAPI"]

    # 3. Legitimate non-RISK feedback remains functional
    fb_exam = c.get(f"/applicant/application/{a_exam.application_id}/rejection-feedback", headers=hdr(u["new"]))
    assert fb_exam.status_code == 200
    assert fb_exam.json()["data"]["rejection_explanation"]["main_reason"] == "Exam score below cutoff"


def test_apply_commit_failure_rolls_back_and_skips_ats_task(portal_env):
    """Failed apply commit rolls back and schedules zero ATS tasks; duplicate apply schedules zero ATS tasks."""
    c, db, hdr, u = portal_env["client"], portal_env["db"], portal_env["hdr"], portal_env["users"]
    Job = portal_env["models"]["Job"]
    Application = portal_env["models"]["Application"]
    rec_id = portal_env["rec_profile"].recruiter_id
    j = _create_job(db, Job, rec_id, title="Atomic Role", last_date=date.today() + timedelta(days=3))

    c.post(
        "/applicant/profile",
        json={"education": "B.Tech", "skills": "Python", "experience": "2 years"},
        headers=hdr(u["new"]),
    )

    ats_calls = []

    def _spy_ats(*args, **kwargs):
        ats_calls.append(args)

    with (
        patch("app.routes.applicant.run_ats_for_application", side_effect=_spy_ats),
        patch.object(db, "commit", side_effect=RuntimeError("simulated commit failure")),
    ):
        r_fail = c.post(f"/applicant/apply/{j.job_id}", headers=hdr(u["new"]))
    assert r_fail.status_code == 500
    assert ats_calls == []
    assert db.query(Application).filter(Application.job_id == j.job_id).count() == 0

    # Valid apply schedules exactly 1 ATS call; duplicate apply schedules 0 more
    with patch("app.routes.applicant.run_ats_for_application", side_effect=_spy_ats):
        r_ok = c.post(f"/applicant/apply/{j.job_id}", headers=hdr(u["new"]))
        r_dup = c.post(f"/applicant/apply/{j.job_id}", headers=hdr(u["new"]))
    assert r_ok.status_code == 200
    assert r_dup.status_code == 400
    assert len(ats_calls) == 1
