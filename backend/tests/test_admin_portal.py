"""
Isolated SQLite regression tests for Step 8B-1.1 administrator core backend
security and functional corrections.

Covers all nine endpoints in backend/app/routes/admin.py:
  - GET  /admin/pending-recruiters
  - GET  /admin/recruiters
  - PUT  /admin/approve-recruiter/{recruiter_id}
  - PUT  /admin/reject-recruiter/{recruiter_id}
  - GET  /admin/pending-jobs
  - PUT  /admin/approve-job/{job_id}
  - PUT  /admin/reject-job/{job_id}
  - GET  /admin/users
  - GET  /admin/analytics

Safety guarantees:
  - Never imports app.main and never connects to MySQL or external services.
  - Uses isolated temporary SQLite databases and synthetic test accounts only.
  - NOTE: SQLite ignores FOR UPDATE row locks; real InnoDB concurrency testing
    is scheduled separately in Step 8C-1.
"""

from datetime import date, datetime, timedelta, timezone
import os
import secrets
from unittest.mock import patch

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

os.environ["DATABASE_URL"] = "mysql+pymysql://unused:unused@127.0.0.1:1/unused_primary"
os.environ["EXAM_DATABASE_URL"] = "mysql+pymysql://unused:unused@127.0.0.1:1/unused_exam"
os.environ["SECRET_KEY"] = secrets.token_urlsafe(48)
os.environ["ENVIRONMENT"] = "testing"


@pytest.fixture()
def admin_env(tmp_path):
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
    from app.models.user import User
    from app.routes import (
        admin as admin_route,
        job as job_route,
        recruiter as recruiter_route,
    )
    from app.utils.security import create_access_token, hash_password

    db_path = tmp_path / "admin_portal.sqlite3"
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
    app.include_router(job_route.router)
    app.include_router(recruiter_route.router)

    pw_hash = hash_password("SynthAdminPass123")
    u_admin = User(name="Synth Admin", email="admin@example.test", password=pw_hash, role="superadmin", email_verified=True)
    u_rec_a = User(name="Rec Alpha", email="reca@example.test", password=pw_hash, role="recruiter", email_verified=False)
    u_rec_b = User(name="Rec Beta", email="recb@example.test", password=pw_hash, role="recruiter", email_verified=True)
    u_app = User(name="App One", email="app1@example.test", password=pw_hash, role="applicant", email_verified=True)
    db.add_all([u_admin, u_rec_a, u_rec_b, u_app])
    db.commit()

    def hdr(u_or_id, role=None):
        uid = u_or_id.user_id if hasattr(u_or_id, "user_id") else u_or_id
        r = role if role is not None else (u_or_id.role if hasattr(u_or_id, "role") else "applicant")
        return {"Authorization": f"Bearer {create_access_token({'user_id': uid, 'role': r})}"}

    def hdr_expired(u_obj):
        from jose import jwt
        from app.utils.security import ALGORITHM, SECRET_KEY
        exp = datetime.now(timezone.utc) - timedelta(minutes=5)
        tok = jwt.encode({"user_id": u_obj.user_id, "role": u_obj.role, "exp": exp}, SECRET_KEY, algorithm=ALGORITHM)
        return {"Authorization": f"Bearer {tok}"}

    client = TestClient(app)
    try:
        yield {
            "client": client,
            "db": db,
            "engine": engine,
            "hdr": hdr,
            "hdr_expired": hdr_expired,
            "users": {
                "admin": u_admin,
                "rec_a": u_rec_a,
                "rec_b": u_rec_b,
                "app": u_app,
            },
            "pw_hash": pw_hash,
        }
    finally:
        db.close()
        engine.dispose()


def test_admin_authorization_matrix_and_db_role_authority(admin_env):
    from app.models.user import User

    c, db, hdr, hdr_expired, u = (
        admin_env["client"],
        admin_env["db"],
        admin_env["hdr"],
        admin_env["hdr_expired"],
        admin_env["users"],
    )

    dummy_rev_rec = {"review_revision": "rv1." + ("a" * 43)}
    dummy_rev_job = {"review_revision": "jv1." + ("b" * 43)}
    endpoints = [
        ("GET", "/admin/pending-recruiters", None),
        ("GET", "/admin/recruiters", None),
        ("PUT", "/admin/approve-recruiter/1", dummy_rev_rec),
        ("PUT", "/admin/reject-recruiter/1", dummy_rev_rec),
        ("GET", "/admin/pending-jobs", None),
        ("PUT", "/admin/approve-job/1", dummy_rev_job),
        ("PUT", "/admin/reject-job/1", dummy_rev_job),
        ("GET", "/admin/users", None),
        ("GET", "/admin/analytics", None),
    ]

    for method, path, body in endpoints:
        kw = {"json": body} if body is not None else {}
        # Missing auth
        assert c.request(method, path, **kw).status_code in (401, 403), path
        # Invalid & expired tokens
        assert c.request(method, path, headers={"Authorization": "Bearer bad-jwt"}, **kw).status_code == 401, path
        assert c.request(method, path, headers=hdr_expired(u["admin"]), **kw).status_code == 401, path
        # Applicant & recruiter denied
        assert c.request(method, path, headers=hdr(u["app"]), **kw).status_code == 403, path
        assert c.request(method, path, headers=hdr(u["rec_a"]), **kw).status_code == 403, path
        # Spoofed JWT claiming superadmin must NOT override DB role='applicant' or 'recruiter'
        assert c.request(method, path, headers=hdr(u["app"], role="superadmin"), **kw).status_code == 403, path
        assert c.request(method, path, headers=hdr(u["rec_a"], role="superadmin"), **kw).status_code == 403, path

    # Deleted superadmin account rejected with 401
    temp_admin = User(name="Temp Admin", email="tempadmin@example.test", password=admin_env["pw_hash"], role="superadmin")
    db.add(temp_admin)
    db.commit()
    temp_hdr = hdr(temp_admin)
    db.delete(temp_admin)
    db.commit()
    for method, path, body in endpoints:
        kw = {"json": body} if body is not None else {}
        assert c.request(method, path, headers=temp_hdr, **kw).status_code == 401, path

    # Authorized superadmin GET endpoints succeed
    for path in ("/admin/pending-recruiters", "/admin/recruiters", "/admin/pending-jobs", "/admin/users", "/admin/analytics"):
        assert c.get(path, headers=hdr(u["admin"])).status_code == 200


def test_recruiter_approvals_pending_only_freshness_and_rollback(admin_env):
    from app.models.recruiter import RecruiterProfile

    c, db, hdr, u = admin_env["client"], admin_env["db"], admin_env["hdr"], admin_env["users"]
    admin_hdr = hdr(u["admin"])

    # Two pending recruiters + one orphaned profile (missing User)
    rp_a = RecruiterProfile(user_id=u["rec_a"].user_id, company_name="Alpha Corp", company_email="hr@alpha.test", company_size="11-50", verification_status=0)
    rp_b = RecruiterProfile(user_id=u["rec_b"].user_id, company_name="Beta Corp", company_email="hr@beta.test", company_size="51-200", verification_status=0)
    rp_orphan = RecruiterProfile(user_id=99999, company_name="Orphan Corp", company_email="hr@orphan.test", company_size=None, verification_status=0)
    db.add_all([rp_a, rp_b, rp_orphan])
    db.commit()

    pend = c.get("/admin/pending-recruiters", headers=admin_hdr).json()["data"]
    assert [x["recruiter_id"] for x in pend] == [rp_a.recruiter_id, rp_b.recruiter_id, rp_orphan.recruiter_id]
    assert pend[0]["name"] == "Rec Alpha"
    assert pend[0]["email"] == "reca@example.test"
    assert pend[2]["name"] is None
    assert pend[2]["email"] is None
    rev_a = pend[0]["review_revision"]
    rev_b = pend[1]["review_revision"]
    assert rev_a.startswith("rv1.")

    # Missing, malformed, wrong-length, invalid-chars, wrong-prefix, valid-format-bad-sig, wrong-profile, and missing target ID checks
    assert c.put(f"/admin/approve-recruiter/{rp_a.recruiter_id}", json={}, headers=admin_hdr).status_code == 422
    assert c.put(f"/admin/approve-recruiter/{rp_a.recruiter_id}", json={"review_revision": "bad_token_1234567890"}, headers=admin_hdr).status_code == 400
    assert c.put(f"/admin/approve-recruiter/{rp_a.recruiter_id}", json={"review_revision": "rv1.short1234567"}, headers=admin_hdr).status_code == 400
    assert c.put(f"/admin/approve-recruiter/{rp_a.recruiter_id}", json={"review_revision": "rv1.not!valid!b64!!!!"}, headers=admin_hdr).status_code == 400
    assert c.put(f"/admin/approve-recruiter/{rp_a.recruiter_id}", json={"review_revision": "rv1." + ("Z" * 43)}, headers=admin_hdr).status_code == 400  # non-canonical padding bits
    assert c.put(f"/admin/approve-recruiter/{rp_a.recruiter_id}", json={"review_revision": "rv1." + ("A" * 43)}, headers=admin_hdr).status_code == 409  # canonical format, bad HMAC sig
    assert c.put(f"/admin/approve-recruiter/{rp_a.recruiter_id}", json={"review_revision": rev_b}, headers=admin_hdr).status_code == 409
    assert c.put("/admin/approve-recruiter/99999", json={"review_revision": rev_a}, headers=admin_hdr).status_code == 404

    # Material change after review -> stale revision rejected (409) on both approve & reject
    assert c.put("/recruiter/profile", json={"company_name": "Alpha Renamed Corp"}, headers=hdr(u["rec_a"])).status_code == 200
    assert c.put(f"/admin/approve-recruiter/{rp_a.recruiter_id}", json={"review_revision": rev_a}, headers=admin_hdr).status_code == 409
    assert c.put(f"/admin/reject-recruiter/{rp_a.recruiter_id}", json={"review_revision": rev_a}, headers=admin_hdr).status_code == 409

    # Refreshed revision approves rp_a
    pend2 = {x["recruiter_id"]: x for x in c.get("/admin/pending-recruiters", headers=admin_hdr).json()["data"]}
    rev_a2 = pend2[rp_a.recruiter_id]["review_revision"]
    assert c.put(f"/admin/approve-recruiter/{rp_a.recruiter_id}", json={"review_revision": rev_a2}, headers=admin_hdr).status_code == 200
    db.refresh(rp_a)
    assert rp_a.verification_status == 1

    # Verified directory returns enriched fields & revision, ordered deterministically
    verified = c.get("/admin/recruiters", headers=admin_hdr).json()["data"]
    assert len(verified) == 1
    assert verified[0]["recruiter_id"] == rp_a.recruiter_id
    assert verified[0]["company"] == "Alpha Renamed Corp"
    assert verified[0]["company_email"] == "hr@alpha.test"
    assert verified[0]["company_size"] == "11-50"
    assert verified[0]["verification_status"] == 1
    assert verified[0]["status"] == "Active"
    approved_rev = verified[0]["review_revision"]

    # Non-pending guard: repeated approve AND approved->rejected MUST return 409 (even with matching revision!)
    assert c.put(f"/admin/approve-recruiter/{rp_a.recruiter_id}", json={"review_revision": approved_rev}, headers=admin_hdr).status_code == 409
    assert c.put(f"/admin/reject-recruiter/{rp_a.recruiter_id}", json={"review_revision": approved_rev}, headers=admin_hdr).status_code == 409
    db.refresh(rp_a)
    assert rp_a.verification_status == 1

    # Reject rp_b -> non-pending guard blocks repeated reject AND rejected->approved
    assert c.put(f"/admin/reject-recruiter/{rp_b.recruiter_id}", json={"review_revision": rev_b}, headers=admin_hdr).status_code == 200
    db.refresh(rp_b)
    assert rp_b.verification_status == 2
    from app.routes.admin import compute_recruiter_review_revision
    rej_rev_b = compute_recruiter_review_revision(rp_b)
    assert c.put(f"/admin/reject-recruiter/{rp_b.recruiter_id}", json={"review_revision": rej_rev_b}, headers=admin_hdr).status_code == 409
    assert c.put(f"/admin/approve-recruiter/{rp_b.recruiter_id}", json={"review_revision": rej_rev_b}, headers=admin_hdr).status_code == 409

    # Material self-service update returns rejected profile back to pending, allowing fresh approval
    assert c.put("/recruiter/profile", json={"company_name": "Beta Corrected Corp"}, headers=hdr(u["rec_b"])).status_code == 200
    db.refresh(rp_b)
    assert rp_b.verification_status == 0
    pend3 = {x["recruiter_id"]: x for x in c.get("/admin/pending-recruiters", headers=admin_hdr).json()["data"]}
    assert c.put(f"/admin/approve-recruiter/{rp_b.recruiter_id}", json={"review_revision": pend3[rp_b.recruiter_id]["review_revision"]}, headers=admin_hdr).status_code == 200

    # Commit failure rolls back cleanly and returns sanitized 500
    rev_orphan = pend3[rp_orphan.recruiter_id]["review_revision"]
    with patch.object(db, "commit", side_effect=RuntimeError("SECRET_DB_TRACE")):
        r_err = c.put(f"/admin/approve-recruiter/{rp_orphan.recruiter_id}", json={"review_revision": rev_orphan}, headers=admin_hdr)
    assert r_err.status_code == 500
    assert "SECRET_DB_TRACE" not in r_err.json()["detail"]
    db.refresh(rp_orphan)
    assert rp_orphan.verification_status == 0


def test_job_approvals_full_contract_freshness_guards_and_visibility(admin_env):
    from app.models.job import Job
    from app.models.recruiter import RecruiterProfile
    from app.routes.admin import compute_job_review_revision, compute_recruiter_review_revision

    c, db, hdr, u = admin_env["client"], admin_env["db"], admin_env["hdr"], admin_env["users"]
    admin_hdr = hdr(u["admin"])

    rp_ver = RecruiterProfile(user_id=u["rec_a"].user_id, company_name="Verified Co", company_email="hr@verified.test", company_size="11-50", verification_status=1)
    rp_unv = RecruiterProfile(user_id=u["rec_b"].user_id, company_name="Pending Co", company_email="hr@pending.test", company_size="1-10", verification_status=0)
    db.add_all([rp_ver, rp_unv])
    db.commit()

    today = date.today()
    j_null = Job(recruiter_id=rp_ver.recruiter_id, title="Null Deadline Role", description="Valid job description for null deadline.", required_skills="Python", required_skill_level="Intermediate", experience_required="2y", salary=None, location="Remote", job_type="Full-time", last_date=None, status=0)
    j_today = Job(recruiter_id=rp_ver.recruiter_id, title="Today Deadline Role", description="Valid job description for today deadline.", required_skills="SQL", required_skill_level="Beginner", experience_required="1y", salary="10L", location="Pune", job_type="Full-time", last_date=today, status=0)
    j_exp = Job(recruiter_id=rp_ver.recruiter_id, title="Expired Pending Role", description="Expired job pending review.", required_skills="Go", required_skill_level="Advanced", experience_required="4y", salary=None, location="Remote", job_type="Contract", last_date=today - timedelta(days=2), status=0)
    j_unv = Job(recruiter_id=rp_unv.recruiter_id, title="Unverified Rec Job", description="Pending job from unverified recruiter.", required_skills="Java", required_skill_level="Intermediate", experience_required="3y", salary=None, location="Delhi", job_type="Hybrid", last_date=today + timedelta(days=10), status=0)
    j_revoked = Job(recruiter_id=rp_ver.recruiter_id, title="Revoked After Review", description="Pending job whose recruiter changes email.", required_skills="Rust", required_skill_level="Intermediate", experience_required="2y", salary=None, location="Remote", job_type="Full-time", last_date=today + timedelta(days=15), status=0)
    j_orphan = Job(recruiter_id=None, title="Orphan Job", description="No recruiter attached.", required_skills="C", required_skill_level="Beginner", experience_required="0y", salary=None, location=None, job_type="Internship", last_date=None, status=0)
    j_closed = Job(recruiter_id=rp_ver.recruiter_id, title="Closed Job", description="Already closed.", required_skills="Python", required_skill_level="Intermediate", experience_required="2y", salary=None, location="Remote", job_type="Full-time", last_date=None, status=3)
    db.add_all([j_null, j_today, j_exp, j_unv, j_revoked, j_orphan, j_closed])
    db.commit()

    pend_list = c.get("/admin/pending-jobs", headers=admin_hdr).json()["data"]
    assert [x["job_id"] for x in pend_list] == [j_null.job_id, j_today.job_id, j_exp.job_id, j_unv.job_id, j_revoked.job_id, j_orphan.job_id]
    by_id = {x["job_id"]: x for x in pend_list}

    # Verify full enriched fields & honest nulls (no fabricated company name)
    item_null = by_id[j_null.job_id]
    for k in (
        "job_id", "recruiter_id", "title", "description", "company", "company_email",
        "required_skills", "required_skill_level", "experience_required", "salary",
        "location", "job_type", "last_date", "created_at", "status",
        "recruiter_verification_status", "review_revision",
    ):
        assert k in item_null
    assert item_null["last_date"] is None
    assert item_null["salary"] is None
    assert item_null["company"] == "Verified Co"
    assert item_null["recruiter_verification_status"] == 1
    assert item_null["review_revision"].startswith("jv1.")
    assert by_id[j_today.job_id]["last_date"] == today.isoformat()
    assert by_id[j_orphan.job_id]["company"] is None
    assert by_id[j_orphan.job_id]["company_email"] is None
    assert by_id[j_orphan.job_id]["recruiter_verification_status"] is None

    # Revision error semantics: missing (422), malformed/bad-length/bad-chars (400), recruiter rv1. token (400), valid-format bad-sig (409), wrong job (409), missing job (404)
    assert c.put(f"/admin/approve-job/{j_null.job_id}", json={}, headers=admin_hdr).status_code == 422
    assert c.put(f"/admin/approve-job/{j_null.job_id}", json={"review_revision": "bad_fmt_1234567890"}, headers=admin_hdr).status_code == 400
    assert c.put(f"/admin/approve-job/{j_null.job_id}", json={"review_revision": "jv1.short1234567"}, headers=admin_hdr).status_code == 400
    assert c.put(f"/admin/approve-job/{j_null.job_id}", json={"review_revision": "jv1.not!valid!b64!!!!"}, headers=admin_hdr).status_code == 400
    assert c.put(f"/admin/approve-job/{j_null.job_id}", json={"review_revision": "jv1." + ("Z" * 43)}, headers=admin_hdr).status_code == 400  # non-canonical padding bits
    assert c.put(f"/admin/approve-job/{j_null.job_id}", json={"review_revision": "jv1." + ("A" * 43)}, headers=admin_hdr).status_code == 409  # canonical format, bad HMAC sig
    rec_tok = compute_recruiter_review_revision(rp_ver)
    assert c.put(f"/admin/approve-job/{j_null.job_id}", json={"review_revision": rec_tok}, headers=admin_hdr).status_code == 400
    assert c.put(f"/admin/reject-job/{j_null.job_id}", json={"review_revision": rec_tok}, headers=admin_hdr).status_code == 400
    assert c.put(f"/admin/approve-job/{j_null.job_id}", json={"review_revision": by_id[j_today.job_id]["review_revision"]}, headers=admin_hdr).status_code == 409
    assert c.put("/admin/approve-job/99999", json={"review_revision": item_null["review_revision"]}, headers=admin_hdr).status_code == 404

    # Expired pending job & unverified recruiter job & orphan job CANNOT be approved (409)
    assert c.put(f"/admin/approve-job/{j_exp.job_id}", json={"review_revision": by_id[j_exp.job_id]["review_revision"]}, headers=admin_hdr).status_code == 409
    assert c.put(f"/admin/approve-job/{j_unv.job_id}", json={"review_revision": by_id[j_unv.job_id]["review_revision"]}, headers=admin_hdr).status_code == 409
    assert c.put(f"/admin/approve-job/{j_orphan.job_id}", json={"review_revision": by_id[j_orphan.job_id]["review_revision"]}, headers=admin_hdr).status_code == 409

    # Closed job cannot be overwritten (even with matching revision)
    closed_rev = compute_job_review_revision(j_closed, rp_ver)
    assert c.put(f"/admin/approve-job/{j_closed.job_id}", json={"review_revision": closed_rev}, headers=admin_hdr).status_code == 409
    assert c.put(f"/admin/reject-job/{j_closed.job_id}", json={"review_revision": closed_rev}, headers=admin_hdr).status_code == 409

    # Null deadline & today's deadline succeed; approved jobs become visible on /jobs/approved
    assert c.put(f"/admin/approve-job/{j_null.job_id}", json={"review_revision": by_id[j_null.job_id]["review_revision"]}, headers=admin_hdr).status_code == 200
    assert c.put(f"/admin/approve-job/{j_today.job_id}", json={"review_revision": by_id[j_today.job_id]["review_revision"]}, headers=admin_hdr).status_code == 200
    public_ids = {x["job_id"] for x in c.get("/jobs/approved").json()["data"]}
    assert {j_null.job_id, j_today.job_id}.issubset(public_ids)

    # Repeated approval & approved->rejected blocked (409)
    db.refresh(j_null)
    approved_job_rev = compute_job_review_revision(j_null, rp_ver)
    assert c.put(f"/admin/approve-job/{j_null.job_id}", json={"review_revision": approved_job_rev}, headers=admin_hdr).status_code == 409
    assert c.put(f"/admin/reject-job/{j_null.job_id}", json={"review_revision": approved_job_rev}, headers=admin_hdr).status_code == 409

    # Expired pending job & unverified recruiter job CAN be rejected; rejected jobs excluded from /jobs/approved
    assert c.put(f"/admin/reject-job/{j_exp.job_id}", json={"review_revision": by_id[j_exp.job_id]["review_revision"]}, headers=admin_hdr).status_code == 200
    assert c.put(f"/admin/reject-job/{j_unv.job_id}", json={"review_revision": by_id[j_unv.job_id]["review_revision"]}, headers=admin_hdr).status_code == 200
    public_ids_after = {x["job_id"] for x in c.get("/jobs/approved").json()["data"]}
    assert j_exp.job_id not in public_ids_after
    assert j_unv.job_id not in public_ids_after

    # Repeated rejection & rejected->approved blocked (409)
    db.refresh(j_exp)
    rej_job_rev = compute_job_review_revision(j_exp, rp_ver)
    assert c.put(f"/admin/reject-job/{j_exp.job_id}", json={"review_revision": rej_job_rev}, headers=admin_hdr).status_code == 409
    assert c.put(f"/admin/approve-job/{j_exp.job_id}", json={"review_revision": rej_job_rev}, headers=admin_hdr).status_code == 409

    # Commit failure rolls back cleanly without leaking raw exceptions
    with patch.object(db, "commit", side_effect=RuntimeError("SECRET_JOB_ERR")):
        r_fail = c.put(f"/admin/reject-job/{j_orphan.job_id}", json={"review_revision": by_id[j_orphan.job_id]["review_revision"]}, headers=admin_hdr)
    assert r_fail.status_code == 500
    assert "SECRET_JOB_ERR" not in r_fail.json()["detail"]
    db.refresh(j_orphan)
    assert j_orphan.status == 0

    # Stale revision after recruiter company email change -> verification reset blocks approve (409)
    old_rev = by_id[j_revoked.job_id]["review_revision"]
    assert c.put("/recruiter/profile", json={"company_email": "changed@verified-example.com"}, headers=hdr(u["rec_a"])).status_code == 200
    assert c.put(f"/admin/approve-job/{j_revoked.job_id}", json={"review_revision": old_rev}, headers=admin_hdr).status_code == 409
    db.refresh(rp_ver)
    db.refresh(j_revoked)
    fresh_revoked = compute_job_review_revision(j_revoked, rp_ver)
    assert c.put(f"/admin/approve-job/{j_revoked.job_id}", json={"review_revision": fresh_revoked}, headers=admin_hdr).status_code == 409
    # Still rejectable with fresh revision
    assert c.put(f"/admin/reject-job/{j_revoked.job_id}", json={"review_revision": fresh_revoked}, headers=admin_hdr).status_code == 200


def test_users_directory_read_only_and_no_sensitive_fields(admin_env):
    c, db, hdr, u = admin_env["client"], admin_env["db"], admin_env["hdr"], admin_env["users"]
    rows = c.get("/admin/users", headers=hdr(u["admin"])).json()["data"]

    # Superadmin excluded; ordered deterministically by user_id ASC
    ids = [r["user_id"] for r in rows]
    assert ids == sorted(ids)
    assert u["admin"].user_id not in ids
    assert {u["rec_a"].user_id, u["rec_b"].user_id, u["app"].user_id} == set(ids)

    by_id = {r["user_id"]: r for r in rows}
    assert by_id[u["rec_a"].user_id]["email_verified"] is False
    assert by_id[u["app"].user_id]["email_verified"] is True
    assert by_id[u["app"].user_id]["created_at"] is not None
    assert by_id[u["app"].user_id]["status"] == "Active"
    for r in rows:
        for forbidden in ("password", "password_hash", "token", "jwt", "secret"):
            assert forbidden not in r


def test_analytics_reconciliation_edge_cases_and_batched_listings(admin_env):
    from app.models.applicant import ApplicantProfile
    from app.models.application import Application
    from app.models.exam import ExamSession, ExamStatus
    from app.models.interview import Interview
    from app.models.job import Job
    from app.models.recruiter import RecruiterProfile
    from app.models.result import ExamResult
    from app.models.user import User

    c, db, engine, hdr, u = (
        admin_env["client"],
        admin_env["db"],
        admin_env["engine"],
        admin_env["hdr"],
        admin_env["users"],
    )
    admin_hdr = hdr(u["admin"])

    # Baseline (zero jobs/apps/profiles, 4 users: 1 superadmin, 2 recruiters, 1 applicant)
    empty = c.get("/admin/analytics", headers=admin_hdr).json()["data"]
    assert empty["total_users"] == 4
    assert empty["total_applicants"] == 1
    assert empty["total_recruiters"] == 2
    assert empty["total_superadmins"] == 1
    assert empty["other_users"] == 0
    assert empty["pending_recruiters"] == 0
    assert empty["pending_jobs"] == 0
    assert empty["total_jobs"] == 0
    assert empty["job_status_counts"] == {"Pending Approval": 0, "Approved": 0, "Rejected": 0, "Closed": 0}
    assert empty["total_applications"] == 0
    assert empty["application_stage_counts"] == {"Pending": 0, "ATS Passed": 0, "Shortlisted": 0, "Selected": 0, "Rejected": 0}
    assert empty["total_interviews"] == 0
    assert empty["active_scheduled_interviews"] == 0
    assert empty["total_hires"] == 0
    assert empty["selected_applications"] == 0

    # Add unexpected legacy role + unexpected job status to confirm honest reconciliation
    u_legacy = User(name="Legacy Role", email="legacy@example.test", password=admin_env["pw_hash"], role="auditor")
    db.add(u_legacy)
    rp_pend = RecruiterProfile(user_id=u["rec_a"].user_id, company_name="Pend Co", company_email="p@co.test", verification_status=0)
    rp_app = RecruiterProfile(user_id=u["rec_b"].user_id, company_name="Ver Co", company_email="v@co.test", verification_status=1)
    ap = ApplicantProfile(user_id=u["app"].user_id, skills="Python")
    db.add_all([rp_pend, rp_app, ap])
    db.commit()

    today = date.today()
    j_pend = Job(recruiter_id=rp_app.recruiter_id, title="Pend", status=0, last_date=today - timedelta(days=1))
    j_appr = Job(recruiter_id=rp_app.recruiter_id, title="Appr", status=1, last_date=today + timedelta(days=5))
    j_rej = Job(recruiter_id=rp_app.recruiter_id, title="Rej", status=2)
    j_cls = Job(recruiter_id=rp_app.recruiter_id, title="Cls", status=3)
    j_unk = Job(recruiter_id=rp_app.recruiter_id, title="Legacy Status", status=9)
    db.add_all([j_pend, j_appr, j_rej, j_cls, j_unk])
    db.commit()

    # Same applicant applies 4 times across different canonical states
    now = datetime.now(timezone.utc)
    a_sel = Application(applicant_id=ap.applicant_id, job_id=j_appr.job_id, ats_score=80.0, eligibility_status=1, recruiter_decision="selected")
    a_sched = Application(applicant_id=ap.applicant_id, job_id=j_pend.job_id, ats_score=75.0, eligibility_status=1, recruiter_decision="interview")
    a_conf = Application(applicant_id=ap.applicant_id, job_id=j_rej.job_id, ats_score=70.0, eligibility_status=1, recruiter_decision="interview")
    a_pend = Application(applicant_id=ap.applicant_id, job_id=j_cls.job_id, ats_score=0.0, eligibility_status=0)
    db.add_all([a_sel, a_sched, a_conf, a_pend])
    db.commit()

    # a_sel has NO ExamResult and a historical cancelled interview
    # a_sched has a cancelled historical interview + 1 active scheduled interview (in the past, undecided)
    # a_conf has ExamResult('selected') overridden by latest Interview('rejected') -> Rejected
    es_conf = ExamSession(application_id=a_conf.application_id, status=ExamStatus.submitted)
    db.add(es_conf)
    db.commit()
    db.add(ExamResult(exam_id=es_conf.exam_id, score=9, total_questions=10, percentage=90.0, status="pass", shortlisted=True, interview_decision="selected"))
    db.add_all([
        Interview(application_id=a_sel.application_id, meeting_link="https://meet.jit.si/s1", scheduled_time=now - timedelta(days=5), status="cancelled", decision="rejected", created_at=now - timedelta(days=6)),
        Interview(application_id=a_sched.application_id, meeting_link="https://meet.jit.si/s2", scheduled_time=now - timedelta(days=3), status="cancelled", decision=None, created_at=now - timedelta(days=4)),
        Interview(application_id=a_sched.application_id, meeting_link="https://meet.jit.si/s3", scheduled_time=now - timedelta(days=1), status="scheduled", decision=None, created_at=now - timedelta(days=1)),
        Interview(application_id=a_conf.application_id, meeting_link="https://meet.jit.si/s4", scheduled_time=now - timedelta(days=1), status="completed", decision="rejected", created_at=now),
    ])
    db.commit()

    stats = c.get("/admin/analytics", headers=admin_hdr).json()["data"]
    assert stats["total_users"] == 5
    assert stats["total_applicants"] + stats["total_recruiters"] + stats["total_superadmins"] + stats["other_users"] == stats["total_users"]
    assert stats["other_users"] == 1
    assert stats["pending_recruiters"] == 1
    assert stats["pending_jobs"] == 1
    assert stats["total_jobs"] == 5
    assert sum(stats["job_status_counts"].values()) == stats["total_jobs"]
    assert stats["job_status_counts"]["Unknown"] == 1
    assert stats["total_applications"] == 4
    assert sum(stats["application_stage_counts"].values()) == stats["total_applications"]
    assert stats["application_stage_counts"] == {"Pending": 1, "ATS Passed": 1, "Shortlisted": 0, "Selected": 1, "Rejected": 1}
    assert stats["total_interviews"] == 4
    assert stats["active_scheduled_interviews"] == 1
    assert stats["total_hires"] == 1
    assert stats["selected_applications"] == 1

    # Confirm no N+1 on GET /admin/pending-recruiters when adding multiple rows
    query_count = 0
    def _count_sql(conn, cursor, statement, parameters, context, executemany):
        nonlocal query_count
        query_count += 1
    event.listen(engine, "before_cursor_execute", _count_sql)
    try:
        assert c.get("/admin/pending-jobs", headers=admin_hdr).status_code == 200
        # 1 auth query + 1 pending jobs query + 1 batched recruiters query = 3
        assert query_count <= 4
    finally:
        event.remove(engine, "before_cursor_execute", _count_sql)
