"""
Isolated functional consistency regression tests for Step 3A.

Safety guarantees:
  - Never imports app.main (no startup create_all / ALTER TABLE against real DBs).
  - Never reads .env or connects to MySQL, Redis, Ollama, Whisper, or Judge0.
  - Uses lazy placeholder DB URLs before app imports; overrides all DB dependencies
    and SessionLocal with isolated in-memory SQLite (StaticPool).
  - Uses real passlib/JWT auth dependencies (never mocked).
  - Mocks external/ML functions only (embed, extract_resume_text, decision engine).
"""

import os
import secrets
import sys
import types
from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock, patch

# Mock ONLY the ML embedding module (numpy/sentence-transformers not installed in backend/.venv).
# Auth, password hashing, JWT, and ORM are NEVER mocked.
_fake_embed_mod = types.ModuleType("app.ml.embed")
_fake_embed_mod.embed = lambda text: [0.0]
_fake_embed_mod.cosine_similarity = lambda a, b: 0.0
sys.modules.setdefault("app.ml.embed", _fake_embed_mod)

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import BigInteger, create_engine
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)


@compiles(BigInteger, "sqlite")
def _compile_bigint_sqlite(element, compiler, **kw):
    return "INTEGER"


os.environ["DATABASE_URL"] = "mysql+pymysql://unused:unused@127.0.0.1:1/unused_primary"
os.environ["EXAM_DATABASE_URL"] = "mysql+pymysql://unused:unused@127.0.0.1:1/unused_exam"
os.environ["SECRET_KEY"] = secrets.token_urlsafe(48)
os.environ["ENVIRONMENT"] = "testing"
os.environ.pop("SUPPORT_EMAIL", None)


@pytest.fixture()
def env():
    from app.database import Base, get_db
    from app.exam_database import ExamBase, get_exam_db
    from app.models.applicant import ApplicantProfile
    from app.models.job import Job
    from app.models.recruiter import RecruiterProfile
    from app.models.user import User
    from app.routes import (
        admin,
        ai_interview,
        applicant,
        dashboard,
        exam,
        exam_coding_routes,
        interview,
        recruiter,
    )
    from app.utils.security import create_access_token, hash_password

    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    exam_engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Session = sessionmaker(bind=engine)
    ExamSess = sessionmaker(bind=exam_engine)

    Base.metadata.create_all(bind=engine)
    ExamBase.metadata.create_all(bind=exam_engine)

    db = Session()
    exam_db = ExamSess()

    pw = hash_password("TestPass123!")
    app_noprofile = User(name="No Profile", email="np@test.local", password=pw, role="applicant")
    app_empty = User(name="Empty Apps", email="ea@test.local", password=pw, role="applicant")
    app_full = User(name="Full App", email="fa@test.local", password=pw, role="applicant")
    rec_noprofile = User(name="Rec NoProf", email="rnp@test.local", password=pw, role="recruiter")
    rec = User(name="Rec Main", email="rm@test.local", password=pw, role="recruiter")
    rec_other = User(name="Rec Other", email="ro@test.local", password=pw, role="recruiter")
    sadmin = User(name="Admin", email="sa@test.local", password=pw, role="superadmin")
    db.add_all([app_noprofile, app_empty, app_full, rec_noprofile, rec, rec_other, sadmin])
    db.commit()
    for u in (app_noprofile, app_empty, app_full, rec_noprofile, rec, rec_other, sadmin):
        db.refresh(u)

    ap_empty = ApplicantProfile(user_id=app_empty.user_id, education="BS", skills="Python", experience="1y")
    ap_full = ApplicantProfile(user_id=app_full.user_id, education="MS", skills="Python,SQL", experience="4y")
    rp = RecruiterProfile(user_id=rec.user_id, company_name="Acme", company_email="hr@acme.local", verification_status=1)
    rp_other = RecruiterProfile(user_id=rec_other.user_id, company_name="Beta", company_email="hr@beta.local", verification_status=1)
    db.add_all([ap_empty, ap_full, rp, rp_other])
    db.commit()

    job1 = Job(recruiter_id=rp.recruiter_id, title="Backend Dev", description="Build APIs", required_skills="Python", status=1)
    job2 = Job(recruiter_id=rp.recruiter_id, title="Data Dev", description="Build ETL", required_skills="SQL", status=1)
    job3 = Job(recruiter_id=rp.recruiter_id, title="Infra Dev", description="Ops", required_skills="Docker", status=1)
    job4 = Job(recruiter_id=rp.recruiter_id, title="Pending Dev", description="Draft", required_skills="Go", status=0)
    db.add_all([job1, job2, job3, job4])
    db.commit()

    app = FastAPI()
    for router in (
        applicant.router,
        recruiter.router,
        dashboard.router,
        admin.router,
        exam.router,
        exam_coding_routes.router,
        interview.router,
        ai_interview.router,
    ):
        app.include_router(router)

    def _get_db():
        yield db

    def _get_exam_db():
        yield exam_db

    app.dependency_overrides[get_db] = _get_db
    app.dependency_overrides[get_exam_db] = _get_exam_db

    def hdr(user):
        return {"Authorization": f"Bearer {create_access_token({'user_id': user.user_id, 'role': user.role})}"}

    yield {
        "app": app,
        "client": TestClient(app),
        "db": db,
        "Session": Session,
        "hdr": hdr,
        "users": {
            "app_noprofile": app_noprofile,
            "app_empty": app_empty,
            "app_full": app_full,
            "rec_noprofile": rec_noprofile,
            "rec": rec,
            "rec_other": rec_other,
            "sadmin": sadmin,
        },
        "profiles": {"ap_empty": ap_empty, "ap_full": ap_full, "rp": rp, "rp_other": rp_other},
        "jobs": {"job1": job1, "job2": job2, "job3": job3, "job4": job4},
    }

    db.close()
    exam_db.close()
    engine.dispose()
    exam_engine.dispose()


def test_duplicate_applicant_applications_route_removed(env):
    routes = [
        r for r in env["app"].routes
        if getattr(r, "path", None) == "/applicant/applications" and "GET" in getattr(r, "methods", set())
    ]
    assert len(routes) == 1
    assert routes[0].endpoint.__module__ == "app.routes.applicant"

    resp = env["client"].get("/applicant/applications", headers=env["hdr"](env["users"]["app_empty"]))
    assert resp.status_code == 200
    assert resp.json() == {"success": True, "data": []}


def test_applicant_dashboard_zero_and_consistent_keys(env):
    c, hdr, u = env["client"], env["hdr"], env["users"]
    expected_keys = {
        "available_jobs",
        "applications_submitted",
        "shortlisted",
        "interviews_scheduled",
        "selected",
        "rejected",
        "application_status_chart",
        "exam_scores_chart",
    }

    # No profile -> 0 counts, consistent keys
    r_np = c.get("/applicant/dashboard", headers=hdr(u["app_noprofile"]))
    assert r_np.status_code == 200
    assert set(r_np.json()["data"].keys()) == expected_keys
    assert r_np.json()["data"]["available_jobs"] == 3
    assert r_np.json()["data"]["applications_submitted"] == 0

    # Profile exists, ZERO applications -> MUST return 0 (not 1!)
    r_empty = c.get("/applicant/dashboard", headers=hdr(u["app_empty"]))
    assert r_empty.status_code == 200
    data = r_empty.json()["data"]
    assert set(data.keys()) == expected_keys
    assert data["applications_submitted"] == 0
    assert data["shortlisted"] == 0
    assert data["interviews_scheduled"] == 0
    assert data["selected"] == 0
    assert data["rejected"] == 0
    assert data["application_status_chart"] == []
    assert data["exam_scores_chart"] == []


def test_dashboard_deduplication_conflicts_and_no_exam_result_sync(env, caplog):
    import logging
    from app.models.application import Application
    from app.models.exam import ExamSession, ExamStatus
    from app.models.interview import Interview
    from app.models.result import ExamResult

    c, db, hdr, u, p, j = env["client"], env["db"], env["hdr"], env["users"], env["profiles"], env["jobs"]
    now = datetime.now(timezone.utc)

    # App 1: Selected via recruiter_decision WITHOUT ExamResult + duplicate cancelled interview
    a1 = Application(applicant_id=p["ap_full"].applicant_id, job_id=j["job1"].job_id, ats_score=80.0, eligibility_status=1, recruiter_decision="selected")
    # App 2: ATS rejected (no ExamResult)
    a2 = Application(applicant_id=p["ap_full"].applicant_id, job_id=j["job2"].job_id, ats_score=30.0, eligibility_status=2)
    # App 3: Shortlisted with conflicting ExamResult("rejected") vs latest Interview("selected")
    # Precedence: Interview("selected") wins -> counted as selected ONLY, never rejected!
    a3 = Application(applicant_id=p["ap_full"].applicant_id, job_id=j["job3"].job_id, ats_score=85.0, eligibility_status=1, recruiter_decision="interview")
    db.add_all([a1, a2, a3])
    db.commit()

    # Duplicate ExamSession/ExamResult for a3 to verify no double counting
    es1 = ExamSession(application_id=a3.application_id, status=ExamStatus.submitted)
    es2 = ExamSession(application_id=a3.application_id, status=ExamStatus.submitted)
    db.add_all([es1, es2])
    db.commit()
    db.add(ExamResult(exam_id=es1.exam_id, score=5, total_questions=10, percentage=50.0, status="pass", shortlisted=False))
    db.add(ExamResult(exam_id=es2.exam_id, score=9, total_questions=10, percentage=90.0, status="pass", shortlisted=True, interview_decision="rejected"))
    # Old cancelled interview + latest selected interview on a3; cancelled interview on a1
    db.add(Interview(application_id=a1.application_id, meeting_link="https://meet.jit.si/c1", scheduled_time=now, status="cancelled", decision="pending", created_at=now - timedelta(hours=1)))
    db.add(Interview(application_id=a3.application_id, meeting_link="https://meet.jit.si/c2", scheduled_time=now, status="cancelled", decision="pending", created_at=now - timedelta(hours=2)))
    db.add(Interview(application_id=a3.application_id, meeting_link="https://meet.jit.si/c3", scheduled_time=now, status="completed", decision="selected", created_at=now))
    db.commit()

    # Applicant dashboard checks + PII-free conflict log
    with caplog.at_level(logging.WARNING, logger="app.utils.application_status"):
        dash = c.get("/applicant/dashboard", headers=hdr(u["app_full"])).json()["data"]
    assert dash["applications_submitted"] == 3
    assert dash["selected"] == 2          # a1 + a3
    assert dash["rejected"] == 1          # a2 only (a3 NOT double-counted as rejected)
    assert dash["shortlisted"] == 1       # a3 milestone
    assert dash["interviews_scheduled"] == 0  # cancelled/completed excluded!
    assert sum(item["count"] for item in dash["application_status_chart"]) == 3
    assert dash["exam_scores_chart"] == [90.0]

    conflict_logs = [rec.getMessage() for rec in caplog.records if "Conflicting historical decision" in rec.getMessage()]
    assert conflict_logs
    for msg in conflict_logs:
        assert f"application_id={a3.application_id}" in msg
        assert "Full App" not in msg
        assert "fa@test.local" not in msg

    # Applicant listing agrees (a3 uses latest ExamSession es2 = 90.0%)
    my_apps = {row["application_id"]: row for row in c.get("/applicant/applications", headers=hdr(u["app_full"])).json()["data"]}
    assert my_apps[a1.application_id]["status"] == "Selected"
    assert my_apps[a2.application_id]["status"] == "Rejected"
    assert my_apps[a3.application_id]["status"] == "Selected"
    assert my_apps[a3.application_id]["exam_score"] == 90.0

    # Recruiter applicants listing agrees (also verifies latest ExamSession ordering!)
    rec_rows = c.get(f"/recruiter/applicants/{j['job3'].job_id}", params={"filter": "all"}, headers=hdr(u["rec"])).json()["data"]["applicants"]
    assert len(rec_rows) == 1
    assert rec_rows[0]["pipeline_stage"] == "selected"
    assert rec_rows[0]["exam_percentage"] == 90.0
    assert rec_rows[0]["shortlisted"] is True
    assert rec_rows[0]["interview_scheduled"] is False

    # Recruiter dashboard agrees on selected_candidates, shortlisted, interviews_scheduled!
    rec_dash = c.get("/recruiter/dashboard", headers=hdr(u["rec"])).json()
    assert rec_dash["selected_candidates"] == 2
    assert rec_dash["shortlisted_candidates"] == 1
    assert rec_dash["interviews_scheduled"] == 0

    # Admin analytics now uses the shared helper and agrees with both portals!
    admin_resp = c.get("/admin/analytics", headers=hdr(u["sadmin"]))
    assert admin_resp.status_code == 200
    admin_stats = admin_resp.json()["data"]
    assert set(admin_stats.keys()) == {
        "total_users",
        "total_applicants",
        "total_recruiters",
        "total_superadmins",
        "other_users",
        "pending_recruiters",
        "pending_jobs",
        "total_jobs",
        "job_status_counts",
        "total_applications",
        "application_stage_counts",
        "total_interviews",
        "active_scheduled_interviews",
        "total_hires",
        "selected_applications",
    }
    assert admin_stats["total_applications"] == 3
    assert admin_stats["total_hires"] == 2
    assert admin_stats["selected_applications"] == 2
    assert admin_stats["active_scheduled_interviews"] == 0


def test_ai_interview_decision_persists_and_syncs_safely(env):
    from app.models.ai_interview_session import AIInterviewSession
    from app.models.application import Application
    from app.models.exam import ExamSession, ExamStatus
    from app.models.interview import Interview
    from app.models.result import ExamResult

    c, db, Session, hdr, u, p, j = (
        env["client"], env["db"], env["Session"], env["hdr"], env["users"], env["profiles"], env["jobs"]
    )
    now = datetime.now(timezone.utc)

    a = Application(applicant_id=p["ap_full"].applicant_id, job_id=j["job1"].job_id, ats_score=80.0, eligibility_status=1, recruiter_decision="interview")
    db.add(a)
    db.commit()
    es = ExamSession(application_id=a.application_id, status=ExamStatus.submitted)
    db.add(es)
    db.commit()
    er = ExamResult(exam_id=es.exam_id, score=8, total_questions=10, percentage=80.0, status="pass", shortlisted=True)
    iv = Interview(application_id=a.application_id, meeting_link="https://meet.jit.si/x", scheduled_time=now, status="cancelled", decision="pending", created_at=now)
    ai_sess = AIInterviewSession(application_id=a.application_id, applicant_id=p["ap_full"].applicant_id, job_id=j["job1"].job_id, status="completed")
    db.add_all([er, iv, ai_sess])
    db.commit()

    resp = c.post(f"/ai-interview/recruiter/session/{ai_sess.session_id}/decision", data={"decision": "selected"}, headers=hdr(u["rec"]))
    assert resp.status_code == 200

    # Verify in a completely FRESH DB session (no stale ORM state)
    fresh = Session()
    try:
        fresh_app = fresh.query(Application).filter(Application.application_id == a.application_id).first()
        fresh_er = fresh.query(ExamResult).filter(ExamResult.result_id == er.result_id).first()
        fresh_iv = fresh.query(Interview).filter(Interview.interview_id == iv.interview_id).first()
        assert fresh_app.recruiter_decision == "selected"
        assert fresh_er.interview_decision == "selected"
        # Cancelled interview MUST NOT be overwritten
        assert fresh_iv.status == "cancelled"
        assert fresh_iv.decision == "pending"
    finally:
        fresh.close()

    # Cross-portal agreement now that ExamResult is synced
    apps_resp = c.get("/applicant/applications", headers=hdr(u["app_full"])).json()["data"]
    assert apps_resp[0]["status"] == "Selected"
    assert c.get("/recruiter/dashboard", headers=hdr(u["rec"])).json()["selected_candidates"] == 1
    assert c.get("/admin/analytics", headers=hdr(u["sadmin"])).json()["data"]["total_hires"] == 1


def test_recruiter_applicants_without_exam_session_and_interview_guards(env):
    from app.models.application import Application
    from app.models.interview import Interview

    c, db, hdr, u, p, j = env["client"], env["db"], env["hdr"], env["users"], env["profiles"], env["jobs"]
    now = datetime.now(timezone.utc)

    # Application with NO ExamSession -> previously raised UnboundLocalError on coding_sub!
    a = Application(applicant_id=p["ap_full"].applicant_id, job_id=j["job1"].job_id, ats_score=80.0, eligibility_status=1)
    db.add(a)
    db.commit()

    for filt in ("all", "all_passed", "interview"):
        r = c.get(f"/recruiter/applicants/{j['job1'].job_id}", params={"filter": filt}, headers=hdr(u["rec"]))
        assert r.status_code == 200
    all_rows = c.get(f"/recruiter/applicants/{j['job1'].job_id}", params={"filter": "all"}, headers=hdr(u["rec"])).json()["data"]["applicants"]
    assert len(all_rows) == 1
    assert all_rows[0]["final_score"] is None
    assert all_rows[0]["interview_scheduled"] is False

    # Missing recruiter profile -> 404 (not AttributeError 500)
    assert c.post("/recruiter/interview/result", json={"application_id": a.application_id, "decision": "selected"}, headers=hdr(u["rec_noprofile"])).status_code == 404
    assert c.post(
        "/recruiter/interview/reschedule",
        json={
            "application_id": a.application_id,
            "expected_interview_id": 1,
            "expected_scheduled_time": "2027-01-01 09:00",
            "scheduled_time": "2027-01-01 10:00",
        },
        headers=hdr(u["rec_noprofile"]),
    ).status_code == 404

    # Invalid decision -> 400; missing application on reschedule -> 404
    assert c.post("/recruiter/interview/result", json={"application_id": a.application_id, "decision": "maybe"}, headers=hdr(u["rec"])).status_code == 400
    assert c.post(
        "/recruiter/interview/reschedule",
        json={
            "application_id": 99999,
            "expected_interview_id": 1,
            "expected_scheduled_time": "2027-01-01 09:00",
            "scheduled_time": "2027-01-01 10:00",
        },
        headers=hdr(u["rec"]),
    ).status_code == 404

    # Active scheduled interview can be rescheduled with matching identity & freshness -> 200
    local_now = datetime.now().replace(second=0, microsecond=0)
    orig_dt = local_now + timedelta(days=1)
    orig_str = orig_dt.strftime("%Y-%m-%d %H:%M")
    iv = Interview(application_id=a.application_id, meeting_link="https://meet.jit.si/ok", scheduled_time=orig_dt, status="scheduled", decision="pending", created_at=now)
    db.add(iv)
    db.commit()
    assert c.post(
        "/recruiter/interview/reschedule",
        json={
            "application_id": a.application_id,
            "expected_interview_id": iv.interview_id,
            "expected_scheduled_time": orig_str,
            "scheduled_time": "2027-01-05 15:00",
        },
        headers=hdr(u["rec"]),
    ).status_code == 200
    # Invalid time format -> 400 (no bare except)
    assert c.post(
        "/recruiter/interview/reschedule",
        json={
            "application_id": a.application_id,
            "expected_interview_id": iv.interview_id,
            "expected_scheduled_time": "2027-01-05 15:00",
            "scheduled_time": "not-a-date",
        },
        headers=hdr(u["rec"]),
    ).status_code == 400

    # Cancelled interview -> cannot reschedule (409) or record result (409)
    iv.status = "cancelled"
    db.commit()
    assert c.post(
        "/recruiter/interview/reschedule",
        json={
            "application_id": a.application_id,
            "expected_interview_id": iv.interview_id,
            "expected_scheduled_time": "2027-01-05 15:00",
            "scheduled_time": "2027-01-06 15:00",
        },
        headers=hdr(u["rec"]),
    ).status_code == 409
    assert c.post("/recruiter/interview/result", json={"application_id": a.application_id, "decision": "selected"}, headers=hdr(u["rec"])).status_code == 409

    # Completed interview -> cannot reschedule (409)
    iv.status = "completed"
    db.commit()
    assert c.post(
        "/recruiter/interview/reschedule",
        json={
            "application_id": a.application_id,
            "expected_interview_id": iv.interview_id,
            "expected_scheduled_time": "2027-01-05 15:00",
            "scheduled_time": "2027-01-07 15:00",
        },
        headers=hdr(u["rec"]),
    ).status_code == 409

    # Cancelled row does NOT appear as interview_scheduled=True
    iv.status = "cancelled"
    db.commit()
    rows_after = c.get(f"/recruiter/applicants/{j['job1'].job_id}", params={"filter": "all"}, headers=hdr(u["rec"])).json()["data"]["applicants"]
    assert rows_after[0]["interview_scheduled"] is False


def test_background_ats_wrapper_session_ownership_and_guards(env):
    from app.models.application import Application
    from app.services import ats_service

    db, Session, p, j = env["db"], env["Session"], env["profiles"], env["jobs"]
    a_pending = Application(applicant_id=p["ap_full"].applicant_id, job_id=j["job1"].job_id, ats_score=0.0, eligibility_status=0)
    a_decided = Application(applicant_id=p["ap_full"].applicant_id, job_id=j["job2"].job_id, ats_score=75.0, eligibility_status=1, recruiter_decision="interview")
    db.add_all([a_pending, a_decided])
    db.commit()

    closed_flags = []

    def _tracked_session():
        s = Session()
        orig_close = s.close
        def _close():
            closed_flags.append(True)
            orig_close()
        s.close = _close
        return s

    # Mock ONLY external/ML scoring (never real ML or DB)
    with (
        patch("app.database.SessionLocal", side_effect=_tracked_session),
        patch("app.services.ats_service.run_ats_from_resume") as mock_run,
    ):
        # 1. Valid pending app runs with a fresh session and closes it
        ats_service.run_ats_for_application(a_pending.application_id, p["ap_full"].applicant_id, j["job1"].job_id)
        assert mock_run.call_count == 1
        assert mock_run.call_args.args[3] is not db
        assert len(closed_flags) == 1

        # 2. Already evaluated/decided app is skipped (delayed/duplicate guard)
        ats_service.run_ats_for_application(a_decided.application_id, p["ap_full"].applicant_id, j["job2"].job_id)
        assert mock_run.call_count == 1
        assert len(closed_flags) == 2

        # 3. Relationship mismatch is skipped safely
        ats_service.run_ats_for_application(a_pending.application_id, 99999, j["job1"].job_id)
        assert mock_run.call_count == 1
        assert len(closed_flags) == 3

        # 4. Missing application is skipped safely
        ats_service.run_ats_for_application(99999, p["ap_full"].applicant_id, j["job1"].job_id)
        assert mock_run.call_count == 1
        assert len(closed_flags) == 4

    # 5. Exception inside run_ats_from_resume rolls back and closes session
    with (
        patch("app.database.SessionLocal", side_effect=_tracked_session),
        patch("app.services.ats_service.run_ats_from_resume", side_effect=RuntimeError("boom")),
    ):
        ats_service.run_ats_for_application(a_pending.application_id, p["ap_full"].applicant_id, j["job1"].job_id)
        assert len(closed_flags) == 5


def test_exam_log_closed_assessment_returns_409_and_safe_errors(env, monkeypatch):
    from app.models.ai_interview_session import AIInterviewSession
    from app.models.application import Application
    from app.models.exam import ExamSession, ExamStatus
    from app.models.exam_log import ExamLog

    c, db, hdr, u, p, j = env["client"], env["db"], env["hdr"], env["users"], env["profiles"], env["jobs"]
    a = Application(applicant_id=p["ap_full"].applicant_id, job_id=j["job1"].job_id, ats_score=80.0, eligibility_status=1)
    db.add(a)
    db.commit()
    es_open = ExamSession(application_id=a.application_id, status=ExamStatus.in_progress)
    es_closed = ExamSession(application_id=a.application_id, status=ExamStatus.submitted)
    es_blocked = ExamSession(application_id=a.application_id, status=ExamStatus.blocked)
    db.add_all([es_open, es_closed, es_blocked])
    db.commit()

    # Open exam accepts valid log
    r_ok = c.post(
        "/exam/log",
        json={"exam_session_id": es_open.exam_id, "event_type": "TAB_SWITCH", "timestamp": "2026-12-20T10:00:00Z"},
        headers=hdr(u["app_full"]),
    )
    assert r_ok.status_code == 200

    # Closed exam rejects late event with 409 and does NOT insert log or mutate status
    r_closed = c.post(
        "/exam/log",
        json={"exam_session_id": es_closed.exam_id, "event_type": "TAB_SWITCH", "timestamp": "2026-12-20T10:00:00Z"},
        headers=hdr(u["app_full"]),
    )
    assert r_closed.status_code == 409
    assert db.query(ExamLog).filter(ExamLog.exam_id == es_closed.exam_id).count() == 0
    db.refresh(es_closed)
    assert es_closed.status == ExamStatus.submitted

    # Blocked exam submit uses generic support text (no hardcoded personal email)
    monkeypatch.delenv("SUPPORT_EMAIL", raising=False)
    r_blk = c.post(f"/exam/submit/{es_blocked.exam_id}", json={"answers": []}, headers=hdr(u["app_full"]))
    assert r_blk.status_code == 403
    assert "rd2910@srmist.edu.in" not in r_blk.json()["detail"]
    assert "platform support" in r_blk.json()["detail"].lower()

    # Configurable SUPPORT_EMAIL is honored when set
    monkeypatch.setenv("SUPPORT_EMAIL", "support@example.org")
    r_blk2 = c.post(f"/exam/submit/{es_blocked.exam_id}", json={"answers": []}, headers=hdr(u["app_full"]))
    assert "support@example.org" in r_blk2.json()["detail"]

    # Decision Engine error does NOT leak internal exception details
    from app.models.ai_interview_session import AIInterviewAnswer
    sess = AIInterviewSession(application_id=a.application_id, applicant_id=p["ap_full"].applicant_id, job_id=j["job1"].job_id, status="completed")
    db.add(sess)
    db.commit()
    db.add(AIInterviewAnswer(session_id=sess.session_id, question_number=1, question_text="Q1", transcript="A1"))
    db.commit()
    with patch("app.routes.ai_interview.de_service.run_decision_engine", side_effect=RuntimeError("SECRET_INTERNAL_STACK")):
        r_de = c.post(f"/ai-interview/recruiter/session/{sess.session_id}/rerun-decision", headers=hdr(u["rec"]))
    assert r_de.status_code == 500
    assert "SECRET_INTERNAL_STACK" not in r_de.json()["detail"]


def test_admin_analytics_zero_data_and_deduplication(env):
    from app.models.application import Application
    from app.models.exam import ExamSession, ExamStatus
    from app.models.interview import Interview
    from app.models.result import ExamResult

    c, db, hdr, u, p, j = env["client"], env["db"], env["hdr"], env["users"], env["profiles"], env["jobs"]
    now = datetime.now(timezone.utc)

    # Non-superadmin rejected
    assert c.get("/admin/analytics", headers=hdr(u["rec"])).status_code == 403
    assert c.get("/admin/analytics", headers=hdr(u["app_full"])).status_code == 403

    # Zero-data state
    empty_stats = c.get("/admin/analytics", headers=hdr(u["sadmin"])).json()["data"]
    assert empty_stats["total_applications"] == 0
    assert empty_stats["total_interviews"] == 0
    assert empty_stats["total_hires"] == 0

    # App 1: Selected via recruiter_decision with NO ExamResult and a stale cancelled interview holding decision='rejected'
    a1 = Application(applicant_id=p["ap_full"].applicant_id, job_id=j["job1"].job_id, ats_score=80.0, eligibility_status=1, recruiter_decision="selected")
    # App 2: Duplicate selected ExamResults & duplicate selected Interviews -> must count ONCE
    a2 = Application(applicant_id=p["ap_full"].applicant_id, job_id=j["job2"].job_id, ats_score=85.0, eligibility_status=1, recruiter_decision="selected")
    # App 3: Conflicting ExamResult('selected') vs latest non-cancelled Interview('rejected') -> NOT a hire
    a3 = Application(applicant_id=p["ap_full"].applicant_id, job_id=j["job3"].job_id, ats_score=78.0, eligibility_status=1, recruiter_decision="interview")
    db.add_all([a1, a2, a3])
    db.commit()

    db.add(Interview(application_id=a1.application_id, meeting_link="https://meet.jit.si/x1", scheduled_time=now, status="cancelled", decision="rejected", created_at=now))

    es2a = ExamSession(application_id=a2.application_id, status=ExamStatus.submitted)
    es2b = ExamSession(application_id=a2.application_id, status=ExamStatus.submitted)
    es3 = ExamSession(application_id=a3.application_id, status=ExamStatus.submitted)
    db.add_all([es2a, es2b, es3])
    db.commit()
    db.add_all([
        ExamResult(exam_id=es2a.exam_id, score=8, total_questions=10, percentage=80.0, status="pass", shortlisted=True, interview_decision="selected"),
        ExamResult(exam_id=es2b.exam_id, score=9, total_questions=10, percentage=90.0, status="pass", shortlisted=True, interview_decision="selected"),
        ExamResult(exam_id=es2b.exam_id, score=10, total_questions=10, percentage=100.0, status="pass", shortlisted=True, interview_decision="selected"),
        ExamResult(exam_id=es3.exam_id, score=8, total_questions=10, percentage=80.0, status="pass", shortlisted=True, interview_decision="selected"),
    ])
    db.add_all([
        Interview(application_id=a2.application_id, meeting_link="https://meet.jit.si/x2a", scheduled_time=now, status="completed", decision="selected", created_at=now - timedelta(hours=1)),
        Interview(application_id=a2.application_id, meeting_link="https://meet.jit.si/x2b", scheduled_time=now, status="completed", decision="selected", created_at=now),
        Interview(application_id=a3.application_id, meeting_link="https://meet.jit.si/x3", scheduled_time=now, status="completed", decision="rejected", created_at=now),
    ])
    db.commit()

    app_dash = c.get("/applicant/dashboard", headers=hdr(u["app_full"])).json()["data"]
    rec_dash = c.get("/recruiter/dashboard", headers=hdr(u["rec"])).json()
    admin_stats = c.get("/admin/analytics", headers=hdr(u["sadmin"])).json()["data"]

    assert app_dash["selected"] == 2
    assert app_dash["rejected"] == 1
    assert rec_dash["selected_candidates"] == 2
    assert admin_stats["total_hires"] == 2
    assert admin_stats["total_applications"] == 3


def test_interview_result_endpoint_guards_persistence_and_rollback(env):
    from app.models.application import Application
    from app.models.audit_log import AuditLog
    from app.models.exam import ExamSession, ExamStatus
    from app.models.interview import Interview
    from app.models.notification import Notification
    from app.models.result import ExamResult

    c, db, Session, hdr, u, p, j = (
        env["client"], env["db"], env["Session"], env["hdr"], env["users"], env["profiles"], env["jobs"]
    )
    now = datetime.now(timezone.utc)

    a_main = Application(applicant_id=p["ap_full"].applicant_id, job_id=j["job1"].job_id, ats_score=80.0, eligibility_status=1, recruiter_decision="interview")
    a_no_iv = Application(applicant_id=p["ap_full"].applicant_id, job_id=j["job2"].job_id, ats_score=80.0, eligibility_status=1, recruiter_decision="interview")
    a_no_er = Application(applicant_id=p["ap_full"].applicant_id, job_id=j["job3"].job_id, ats_score=80.0, eligibility_status=1, recruiter_decision="interview")
    db.add_all([a_main, a_no_iv, a_no_er])
    db.commit()

    # Auth & validation checks
    assert c.post(f"/interview/result/{a_main.application_id}", json={"decision": "selected"}, headers=hdr(u["app_full"])).status_code == 403
    assert c.post(f"/interview/result/{a_main.application_id}", json={"decision": "selected"}, headers=hdr(u["sadmin"])).status_code == 403
    assert c.post(f"/interview/result/{a_main.application_id}", json={"decision": "selected"}, headers=hdr(u["rec_other"])).status_code == 403
    assert c.post(f"/interview/result/{a_main.application_id}", json={"decision": "selected"}, headers=hdr(u["rec_noprofile"])).status_code == 404
    assert c.post(f"/interview/result/{a_main.application_id}", json={"decision": "maybe"}, headers=hdr(u["rec"])).status_code == 400
    assert c.post("/interview/result/99999", json={"decision": "selected"}, headers=hdr(u["rec"])).status_code == 404
    assert c.post(f"/interview/result/{a_no_iv.application_id}", json={"decision": "selected"}, headers=hdr(u["rec"])).status_code == 404

    # Cancelled-only interview -> 409
    iv_cancelled = Interview(application_id=a_main.application_id, meeting_link="https://meet.jit.si/old", scheduled_time=now, status="cancelled", decision="pending", created_at=now - timedelta(days=1))
    db.add(iv_cancelled)
    db.commit()
    assert c.post(f"/interview/result/{a_main.application_id}", json={"decision": "selected"}, headers=hdr(u["rec"])).status_code == 409

    # Subsequent active scheduled interview (scheduled time elapsed) + ExamResult -> valid decision persists atomically
    es = ExamSession(application_id=a_main.application_id, status=ExamStatus.submitted)
    db.add(es)
    db.commit()
    er = ExamResult(exam_id=es.exam_id, score=8, total_questions=10, percentage=80.0, status="pass", shortlisted=True)
    elapsed_dt = datetime.now().replace(second=0, microsecond=0) - timedelta(hours=1)
    iv_new = Interview(application_id=a_main.application_id, meeting_link="https://meet.jit.si/new", scheduled_time=elapsed_dt, status="scheduled", decision="pending", created_at=now)
    db.add_all([er, iv_new])
    db.commit()

    resp = c.post(f"/interview/result/{a_main.application_id}", json={"decision": "selected", "notes": "Strong hire"}, headers=hdr(u["rec"]))
    assert resp.status_code == 200
    body = resp.json()
    assert body["success"] is True
    assert body["data"] == {"application_id": a_main.application_id, "decision": "selected"}

    # Fresh session confirms all related records updated and old cancelled interview untouched
    fresh = Session()
    try:
        f_old = fresh.query(Interview).filter(Interview.interview_id == iv_cancelled.interview_id).first()
        f_new = fresh.query(Interview).filter(Interview.interview_id == iv_new.interview_id).first()
        f_app = fresh.query(Application).filter(Application.application_id == a_main.application_id).first()
        f_er = fresh.query(ExamResult).filter(ExamResult.result_id == er.result_id).first()
        f_aud = fresh.query(AuditLog).filter(AuditLog.application_id == a_main.application_id).all()
        assert f_old.status == "cancelled" and f_old.decision == "pending"
        assert f_new.status == "completed" and f_new.decision == "selected" and f_new.notes == "Strong hire"
        assert f_app.recruiter_decision == "selected"
        assert f_er.interview_decision == "selected"
        assert len(f_aud) == 1 and f_aud[0].decision == "interview_selected"
    finally:
        fresh.close()

    # Overwriting already-finalized interview via alternate endpoint -> 409, notes unchanged
    assert c.post(f"/interview/result/{a_main.application_id}", json={"decision": "rejected", "notes": "Overwrite"}, headers=hdr(u["rec"])).status_code == 409
    db.refresh(iv_new)
    assert iv_new.decision == "selected" and iv_new.notes == "Strong hire"

    # Pre-finalized application (recruiter_decision='reject') blocks new result -> 409
    a_no_iv.recruiter_decision = "reject"
    db.add(Interview(application_id=a_no_iv.application_id, meeting_link="https://meet.jit.si/r", scheduled_time=now, status="scheduled", decision="pending", created_at=now))
    db.commit()
    assert c.post(f"/interview/result/{a_no_iv.application_id}", json={"decision": "selected"}, headers=hdr(u["rec"])).status_code == 409

    # Valid selection WITHOUT ExamResult does NOT fabricate ExamResult and agrees across all 3 portals
    iv_no_er = Interview(application_id=a_no_er.application_id, meeting_link="https://meet.jit.si/ne", scheduled_time=now, status="scheduled", decision="pending", created_at=now)
    db.add(iv_no_er)
    db.commit()
    notif_count_before = db.query(Notification).count()
    with patch.object(db, "commit", side_effect=RuntimeError("DB_WRITE_FAIL")):
        r_fail = c.post(f"/interview/result/{a_no_er.application_id}", json={"decision": "selected", "notes": "Should rollback"}, headers=hdr(u["rec"]))
    assert r_fail.status_code == 500
    assert "DB_WRITE_FAIL" not in r_fail.json()["detail"]

    fresh2 = Session()
    try:
        assert fresh2.query(Interview).filter(Interview.interview_id == iv_no_er.interview_id).first().status == "scheduled"
        assert fresh2.query(Interview).filter(Interview.interview_id == iv_no_er.interview_id).first().decision == "pending"
        assert fresh2.query(Application).filter(Application.application_id == a_no_er.application_id).first().recruiter_decision == "interview"
        assert fresh2.query(AuditLog).filter(AuditLog.application_id == a_no_er.application_id).count() == 0
        assert fresh2.query(Notification).count() == notif_count_before
    finally:
        fresh2.close()

    # Now succeed without ExamResult
    assert c.post(f"/interview/result/{a_no_er.application_id}", json={"decision": "selected"}, headers=hdr(u["rec"])).status_code == 200
    assert db.query(ExamResult).count() == 1  # Still only er from a_main — zero fake rows!

    assert c.get("/applicant/dashboard", headers=hdr(u["app_full"])).json()["data"]["selected"] == 2
    assert c.get("/recruiter/dashboard", headers=hdr(u["rec"])).json()["selected_candidates"] == 2
    assert c.get("/admin/analytics", headers=hdr(u["sadmin"])).json()["data"]["total_hires"] == 2


def test_ai_interview_decision_blocks_overwriting_legacy_reject_interview(env):
    from app.models.ai_interview_session import AIInterviewSession
    from app.models.application import Application
    from app.models.interview import Interview

    c, db, Session, hdr, u, p, j = (
        env["client"], env["db"], env["Session"], env["hdr"], env["users"], env["profiles"], env["jobs"]
    )
    now = datetime.now(timezone.utc)
    a = Application(applicant_id=p["ap_full"].applicant_id, job_id=j["job1"].job_id, ats_score=80.0, eligibility_status=1, recruiter_decision="interview")
    db.add(a)
    db.commit()
    iv = Interview(application_id=a.application_id, meeting_link="https://meet.jit.si/leg", scheduled_time=now, status="completed", decision="reject", created_at=now)
    ai_sess = AIInterviewSession(application_id=a.application_id, applicant_id=p["ap_full"].applicant_id, job_id=j["job1"].job_id, status="completed")
    db.add_all([iv, ai_sess])
    db.commit()

    # Step 3C: conflicting overwrite attempt via alternate endpoint MUST return 409
    resp = c.post(f"/ai-interview/recruiter/session/{ai_sess.session_id}/decision", data={"decision": "selected"}, headers=hdr(u["rec"]))
    assert resp.status_code == 409
    fresh = Session()
    try:
        assert fresh.query(Interview).filter(Interview.interview_id == iv.interview_id).first().decision == "reject"
        assert fresh.query(Application).filter(Application.application_id == a.application_id).first().recruiter_decision == "interview"
        assert fresh.query(AIInterviewSession).filter(AIInterviewSession.session_id == ai_sess.session_id).first().recruiter_decision is None
    finally:
        fresh.close()


def test_shared_status_helper_unit_rules(caplog):
    import logging
    from types import SimpleNamespace
    from app.utils.application_status import resolve_application_outcome

    # Active scheduled interview suppressed when final outcome exists
    app_sel = SimpleNamespace(application_id=101, eligibility_status=2, recruiter_decision="selected")
    iv_sched = SimpleNamespace(status="scheduled", decision="pending")
    out = resolve_application_outcome(app_sel, None, iv_sched)
    assert out.final_outcome == "selected"
    assert out.status_label == "Selected"
    assert out.interview_scheduled is False
    assert out.has_conflict is False

    # Cancelled interview with stale decision ignored cleanly (no false conflict)
    iv_canc = SimpleNamespace(status="cancelled", decision="rejected")
    out_canc = resolve_application_outcome(app_sel, None, iv_canc)
    assert out_canc.final_outcome == "selected"
    assert out_canc.has_conflict is False

    # Real conflict logs application_id and tokens without PII
    er_rej = SimpleNamespace(shortlisted=True, interview_decision="rejected")
    with caplog.at_level(logging.WARNING, logger="app.utils.application_status"):
        out_conf = resolve_application_outcome(app_sel, er_rej, None)
    assert out_conf.final_outcome == "rejected"
    assert out_conf.is_shortlisted is True
    assert out_conf.has_conflict is True
    assert any("application_id=101" in r.getMessage() for r in caplog.records)


def test_ats_conditional_writes_interleaving_and_technical_failure(env, tmp_path):
    """
    Sequential interleaving tests for ATS conditional updates and failure handling.
    NOTE: These verify conditional SQL predicates and rollback logic in SQLite;
    they do NOT verify multi-connection MySQL InnoDB locking behavior.
    """
    from app.models.application import Application
    from app.models.notification import Notification
    from app.services import ats_service

    db, Session, p, j = env["db"], env["Session"], env["profiles"], env["jobs"]
    fake_pdf = tmp_path / "resume.pdf"
    fake_pdf.write_bytes(b"%PDF-1.4 synthetic")
    p["ap_full"].resume_path = str(fake_pdf)
    db.commit()

    a_race = Application(applicant_id=p["ap_full"].applicant_id, job_id=j["job1"].job_id, ats_score=0.0, eligibility_status=0)
    a_dup = Application(applicant_id=p["ap_full"].applicant_id, job_id=j["job2"].job_id, ats_score=0.0, eligibility_status=0)
    a_err = Application(applicant_id=p["ap_full"].applicant_id, job_id=j["job3"].job_id, ats_score=0.0, eligibility_status=0)
    db.add_all([a_race, a_dup, a_err])
    db.commit()

    # 1. Delayed ATS write interleaved after recruiter decision (computed score, then recruiter decided before UPDATE)
    def _recruiter_decides_mid_ats(_text):
        s_other = Session()
        try:
            row = s_other.query(Application).filter(Application.application_id == a_race.application_id).first()
            row.recruiter_decision = "interview"
            s_other.commit()
        finally:
            s_other.close()
        return "Python SQL experience"

    s_ats = Session()
    try:
        with (
            patch("app.services.ats_service.extract_resume_text", side_effect=_recruiter_decides_mid_ats),
            patch("app.services.ats_service.embed", return_value=[1.0]),
            patch("app.services.ats_service.cosine_similarity", return_value=0.85),
            patch("app.services.ats_service._copy_resume_to_folder") as mock_copy,
        ):
            updated = ats_service.run_ats_from_resume(
                a_race.application_id,
                p["ap_full"],
                j["job1"],
                s_ats,
                expected_applicant_id=p["ap_full"].applicant_id,
                expected_job_id=j["job1"].job_id,
            )
        assert updated is False
        assert mock_copy.call_count == 0
    finally:
        s_ats.close()

    fresh = Session()
    try:
        r_race = fresh.query(Application).filter(Application.application_id == a_race.application_id).first()
        assert r_race.eligibility_status == 0
        assert r_race.ats_score == 0.0
        assert r_race.recruiter_decision == "interview"
        assert fresh.query(Notification).count() == 0
    finally:
        fresh.close()

    # 2. First ATS update succeeds, copies resume, notifies; duplicate second run is skipped
    s_dup = Session()
    try:
        with (
            patch("app.services.ats_service.extract_resume_text", return_value="Python SQL"),
            patch("app.services.ats_service.embed", return_value=[1.0]),
            patch("app.services.ats_service.cosine_similarity", return_value=0.80),
            patch("app.services.ats_service._copy_resume_to_folder") as mock_copy,
        ):
            first = ats_service.run_ats_from_resume(
                a_dup.application_id, p["ap_full"], j["job2"], s_dup,
                expected_applicant_id=p["ap_full"].applicant_id,
                expected_job_id=j["job2"].job_id,
            )
            second = ats_service.run_ats_from_resume(
                a_dup.application_id, p["ap_full"], j["job2"], s_dup,
                expected_applicant_id=p["ap_full"].applicant_id,
                expected_job_id=j["job2"].job_id,
            )
        assert first is True
        assert second is False
        assert mock_copy.call_count == 1
        assert ats_service._update_application(
            a_err.application_id, 99.0, 1, s_dup,
            expected_applicant_id=99999,
            expected_job_id=j["job3"].job_id,
        ) is False
    finally:
        s_dup.close()

    fresh2 = Session()
    try:
        assert fresh2.query(Notification).count() == 1
        r_dup = fresh2.query(Application).filter(Application.application_id == a_dup.application_id).first()
        assert r_dup.eligibility_status == 1 and r_dup.ats_score == 80.0
    finally:
        fresh2.close()

    # 3. Technical failure in resume ATS and profile fallback ATS MUST leave status=0 (NOT reject as 2!)
    s_err = Session()
    try:
        with patch("app.services.ats_service.extract_resume_text", side_effect=RuntimeError("PDF_ENGINE_DOWN")):
            res_resume = ats_service.run_ats_from_resume(a_err.application_id, p["ap_full"], j["job3"], s_err)
        with patch("app.services.ats_service.build_candidate_text", side_effect=RuntimeError("EMBED_DOWN")):
            res_profile = ats_service.run_ats(a_err.application_id, p["ap_full"], j["job3"], s_err)
        assert res_resume is False
        assert res_profile is False
    finally:
        s_err.close()

    fresh3 = Session()
    try:
        r_err = fresh3.query(Application).filter(Application.application_id == a_err.application_id).first()
        assert r_err.eligibility_status == 0
        assert r_err.ats_score == 0.0
    finally:
        fresh3.close()


def test_exam_finalization_atomicity_duplicates_and_rollback(env):
    """
    Verifies single-transaction exam submission/logging, duplicate guards,
    and rollback integrity in SQLite (does NOT prove MySQL FOR UPDATE locking).
    """
    from app.database import get_db
    from app.exam_database import get_exam_db
    from app.models.application import Application
    from app.models.audit_log import AuditLog
    from app.models.exam import ExamSession, ExamStatus
    from app.models.exam_log import ExamLog
    from app.models.exam_question import ExamQuestion
    from app.models.notification import Notification
    from app.models.question_bank import DifficultyLevel, QuestionBank
    from app.models.result import ExamResult

    c, db, Session, hdr, u, p, j = (
        env["client"], env["db"], env["Session"], env["hdr"], env["users"], env["profiles"], env["jobs"]
    )
    exam_db = next(env["app"].dependency_overrides[get_exam_db]())

    q1 = QuestionBank(question_text="2+2?", option_a="3", option_b="4", option_c="5", option_d="6", correct_answer="B", skill_tag="Math", difficulty_level=DifficultyLevel.easy)
    exam_db.add(q1)
    exam_db.commit()

    a = Application(applicant_id=p["ap_full"].applicant_id, job_id=j["job1"].job_id, ats_score=80.0, eligibility_status=1)
    db.add(a)
    db.commit()

    es = ExamSession(application_id=a.application_id, status=ExamStatus.in_progress)
    es_pre = ExamSession(application_id=a.application_id, status=ExamStatus.in_progress)
    es_log = ExamSession(application_id=a.application_id, status=ExamStatus.in_progress)
    db.add_all([es, es_pre, es_log])
    db.commit()

    eq = ExamQuestion(exam_id=es.exam_id, question_id=q1.question_id)
    eq_pre = ExamQuestion(exam_id=es_pre.exam_id, question_id=q1.question_id)
    er_pre = ExamResult(exam_id=es_pre.exam_id, score=1, total_questions=1, percentage=100.0, status="pass", shortlisted=True)
    db.add_all([eq, eq_pre, er_pre])
    db.commit()

    # 1. Pre-existing ExamResult blocks submission with 409
    r_pre = c.post(f"/exam/submit/{es_pre.exam_id}", json={"answers": [{"question_id": q1.question_id, "answer": "B"}]}, headers=hdr(u["app_full"]))
    assert r_pre.status_code == 409

    # 2. Failed commit during submit rolls back answers, result, session status, and audit log
    with patch.object(db, "commit", side_effect=RuntimeError("EXAM_WRITE_FAIL")):
        r_fail = c.post(f"/exam/submit/{es.exam_id}", json={"answers": [{"question_id": q1.question_id, "answer": "B"}]}, headers=hdr(u["app_full"]))
    assert r_fail.status_code == 500
    assert "EXAM_WRITE_FAIL" not in r_fail.json()["detail"]

    fresh = Session()
    try:
        assert fresh.query(ExamSession).filter(ExamSession.exam_id == es.exam_id).first().status == ExamStatus.in_progress
        f_eq = fresh.query(ExamQuestion).filter(ExamQuestion.exam_id == es.exam_id).first()
        assert f_eq.candidate_answer is None and f_eq.is_correct is None
        assert fresh.query(ExamResult).filter(ExamResult.exam_id == es.exam_id).count() == 0
        assert fresh.query(AuditLog).filter(AuditLog.application_id == a.application_id).count() == 0
    finally:
        fresh.close()

    # 3. Clean submit succeeds atomically; duplicate submit returns 400; late log returns 409
    r_ok = c.post(f"/exam/submit/{es.exam_id}", json={"answers": [{"question_id": q1.question_id, "answer": "B"}]}, headers=hdr(u["app_full"]))
    assert r_ok.status_code == 200
    assert r_ok.json()["status"] == "pass"

    assert c.post(f"/exam/submit/{es.exam_id}", json={"answers": [{"question_id": q1.question_id, "answer": "B"}]}, headers=hdr(u["app_full"])).status_code == 400
    assert db.query(ExamResult).filter(ExamResult.exam_id == es.exam_id).count() == 1
    assert db.query(AuditLog).filter(AuditLog.application_id == a.application_id).count() == 1
    assert c.post("/exam/log", json={"exam_session_id": es.exam_id, "event_type": "TAB_SWITCH", "timestamp": "2026-12-20T10:00:00Z"}, headers=hdr(u["app_full"])).status_code == 409
    assert db.query(ExamLog).filter(ExamLog.exam_id == es.exam_id).count() == 0

    # 4. 5th violation atomically blocks session; commit failure leaves zero orphaned log
    for i in range(4):
        assert c.post("/exam/log", json={"exam_session_id": es_log.exam_id, "event_type": "TAB_SWITCH", "timestamp": f"2026-12-20T10:0{i}:00Z"}, headers=hdr(u["app_full"])).status_code == 200
    with patch.object(db, "commit", side_effect=RuntimeError("LOG_FAIL")):
        r_lfail = c.post("/exam/log", json={"exam_session_id": es_log.exam_id, "event_type": "TAB_SWITCH", "timestamp": "2026-12-20T10:04:00Z"}, headers=hdr(u["app_full"]))
    assert r_lfail.status_code == 500
    fresh2 = Session()
    try:
        assert fresh2.query(ExamSession).filter(ExamSession.exam_id == es_log.exam_id).first().status == ExamStatus.in_progress
        assert fresh2.query(ExamLog).filter(ExamLog.exam_id == es_log.exam_id).count() == 4
    finally:
        fresh2.close()

    r_5 = c.post("/exam/log", json={"exam_session_id": es_log.exam_id, "event_type": "TAB_SWITCH", "timestamp": "2026-12-20T10:05:00Z"}, headers=hdr(u["app_full"]))
    assert r_5.status_code == 200 and r_5.json()["is_blocked"] is True
    assert db.query(ExamSession).filter(ExamSession.exam_id == es_log.exam_id).first().status == ExamStatus.blocked
    assert db.query(Notification).count() >= 2


def test_all_decision_endpoints_and_scheduling_parity(env):
    from app.models.ai_interview_session import AIInterviewSession
    from app.models.application import Application
    from app.models.audit_log import AuditLog
    from app.models.interview import Interview
    from app.models.result import ExamResult

    c, db, Session, hdr, u, p, j = (
        env["client"], env["db"], env["Session"], env["hdr"], env["users"], env["profiles"], env["jobs"]
    )
    now = datetime.now(timezone.utc)

    a1 = Application(applicant_id=p["ap_full"].applicant_id, job_id=j["job1"].job_id, ats_score=80.0, eligibility_status=1)
    a2 = Application(applicant_id=p["ap_full"].applicant_id, job_id=j["job2"].job_id, ats_score=80.0, eligibility_status=1)
    a3 = Application(applicant_id=p["ap_full"].applicant_id, job_id=j["job3"].job_id, ats_score=80.0, eligibility_status=1)
    db.add_all([a1, a2, a3])
    db.commit()

    # Historical cancelled interview (even with stale 'rejected') must NOT block either schedule endpoint
    db.add(Interview(application_id=a1.application_id, meeting_link="https://meet.jit.si/old1", scheduled_time=now, status="cancelled", decision="rejected", created_at=now - timedelta(days=1)))
    db.add(Interview(application_id=a2.application_id, meeting_link="https://meet.jit.si/old2", scheduled_time=now, status="cancelled", decision="rejected", created_at=now - timedelta(days=1)))
    db.commit()

    with patch("app.routes.interview.generate_interview_questions", return_value=["Q1"]), patch("app.routes.recruiter.generate_interview_questions", return_value=["Q1"]):
        # Cross-recruiter blocked
        assert c.post(f"/interview/schedule/{a1.application_id}", json={"scheduled_time": "2027-02-01 10:00"}, headers=hdr(u["rec_other"])).status_code == 403
        assert c.post("/recruiter/interview/schedule", json={"application_id": a2.application_id, "scheduled_time": "2027-02-01 10:00"}, headers=hdr(u["rec_other"])).status_code == 403

        # Failed commit on /interview/schedule rolls back atomically
        with patch.object(db, "commit", side_effect=RuntimeError("SCHED_FAIL")):
            assert c.post(f"/interview/schedule/{a1.application_id}", json={"scheduled_time": "2027-02-01 10:00"}, headers=hdr(u["rec"])).status_code == 500
        assert db.query(Interview).filter(Interview.application_id == a1.application_id, Interview.status == "scheduled").count() == 0
        assert db.query(AuditLog).filter(AuditLog.application_id == a1.application_id).count() == 0

        # Both scheduling endpoints succeed after cancellation
        assert c.post(f"/interview/schedule/{a1.application_id}", json={"scheduled_time": "2027-02-01 10:00"}, headers=hdr(u["rec"])).status_code == 200
        assert c.post("/recruiter/interview/schedule", json={"application_id": a2.application_id, "scheduled_time": "2027-02-01 11:00"}, headers=hdr(u["rec"])).status_code == 200

        # Active scheduled interview blocks duplicate scheduling on BOTH endpoints
        assert c.post(f"/interview/schedule/{a1.application_id}", json={"scheduled_time": "2027-02-02 10:00"}, headers=hdr(u["rec"])).status_code == 409
        assert c.post("/recruiter/interview/schedule", json={"application_id": a1.application_id, "scheduled_time": "2027-02-02 10:00"}, headers=hdr(u["rec"])).status_code == 409

        # Advance a1's scheduled interview to elapsed time so post-interview decision is eligible
        iv_a1 = (
            db.query(Interview)
            .filter(Interview.application_id == a1.application_id, Interview.status == "scheduled")
            .first()
        )
        iv_a1.scheduled_time = datetime.now().replace(second=0, microsecond=0) - timedelta(hours=1)
        db.commit()
        iv_a1_time_str = iv_a1.scheduled_time.strftime("%Y-%m-%d %H:%M")

        # Finalize a1 via /recruiter/interview/result -> ALL other decision/reschedule/schedule endpoints return 409!
        ai1 = AIInterviewSession(application_id=a1.application_id, applicant_id=p["ap_full"].applicant_id, job_id=j["job1"].job_id, status="completed")
        db.add(ai1)
        db.commit()
        assert c.post("/recruiter/interview/result", json={"application_id": a1.application_id, "decision": "selected"}, headers=hdr(u["rec"])).status_code == 200
        assert c.post("/recruiter/interview/result", json={"application_id": a1.application_id, "decision": "rejected"}, headers=hdr(u["rec"])).status_code == 409
        assert c.post(f"/interview/result/{a1.application_id}", json={"decision": "rejected"}, headers=hdr(u["rec"])).status_code == 409
        assert c.post(f"/recruiter/decision/{a1.application_id}", json={"decision": "reject"}, headers=hdr(u["rec"])).status_code == 409
        assert c.post(f"/recruiter/decision/{a1.application_id}", json={"decision": "interview"}, headers=hdr(u["rec"])).status_code == 409
        assert c.post(f"/ai-interview/recruiter/session/{ai1.session_id}/decision", data={"decision": "rejected"}, headers=hdr(u["rec"])).status_code == 409
        assert c.post(
            "/recruiter/interview/reschedule",
            json={
                "application_id": a1.application_id,
                "expected_interview_id": iv_a1.interview_id,
                "expected_scheduled_time": iv_a1_time_str,
                "scheduled_time": "2027-02-05 10:00",
            },
            headers=hdr(u["rec"]),
        ).status_code == 409
        assert c.post(f"/interview/schedule/{a1.application_id}", json={"scheduled_time": "2027-02-05 10:00"}, headers=hdr(u["rec"])).status_code == 409
        assert c.post("/recruiter/interview/schedule", json={"application_id": a1.application_id, "scheduled_time": "2027-02-05 10:00"}, headers=hdr(u["rec"])).status_code == 409

        # Finalize a3 via /recruiter/decision ('reject') with rollback check first
        with patch.object(db, "commit", side_effect=RuntimeError("DEC_FAIL")):
            assert c.post(f"/recruiter/decision/{a3.application_id}", json={"decision": "reject"}, headers=hdr(u["rec"])).status_code == 500
        assert db.query(Application).filter(Application.application_id == a3.application_id).first().recruiter_decision is None
        assert db.query(AuditLog).filter(AuditLog.application_id == a3.application_id).count() == 0

        assert c.post(f"/recruiter/decision/{a3.application_id}", json={"decision": "reject"}, headers=hdr(u["rec"])).status_code == 200
        assert c.post(f"/recruiter/decision/{a3.application_id}", json={"decision": "interview"}, headers=hdr(u["rec"])).status_code == 409
        assert c.post(f"/interview/schedule/{a3.application_id}", json={"scheduled_time": "2027-02-05 10:00"}, headers=hdr(u["rec"])).status_code == 409
        assert c.post("/recruiter/interview/schedule", json={"application_id": a3.application_id, "scheduled_time": "2027-02-05 10:00"}, headers=hdr(u["rec"])).status_code == 409

        # No fake ExamResult rows created; all 3 portals agree (a1 selected, a2 scheduled, a3 rejected)
        assert db.query(ExamResult).count() == 0
        app_dash = c.get("/applicant/dashboard", headers=hdr(u["app_full"])).json()["data"]
        rec_dash = c.get("/recruiter/dashboard", headers=hdr(u["rec"])).json()
        adm_dash = c.get("/admin/analytics", headers=hdr(u["sadmin"])).json()["data"]
        assert app_dash["selected"] == 1 and app_dash["interviews_scheduled"] == 1 and app_dash["rejected"] == 1
        assert rec_dash["selected_candidates"] == 1 and rec_dash["interviews_scheduled"] == 1
        assert adm_dash["total_hires"] == 1
