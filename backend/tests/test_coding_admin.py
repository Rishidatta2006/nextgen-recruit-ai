"""
Isolated dual-SQLite regression tests for Step 8B-1.3 coding question-bank
backend security and functional corrections.

Safety guarantees:
  - Never imports app.main and never connects to MySQL, Judge0, or external services.
  - Never executes submitted code or test cases.
  - Uses separate ephemeral SQLite databases for hiring_db and exam_db.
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


def _valid_coding_payload(**overrides):
    data = {
        "title": "Sum Two Numbers",
        "description": "Read two space-separated integers and print their sum.",
        "difficulty": "easy",
        "allowed_languages": ["python", "javascript"],
        "input_format": "Two integers on a single line.",
        "output_format": "Single integer sum.",
        "constraints": "-10^9 <= a, b <= 10^9",
        "sample_input": "  1 2  \n",
        "sample_output": "3\n",
        "hidden_test_cases": [
            {"input": "  10 20\n", "expected_output": "30\n"},
            {"input": "", "expected_output": ""},
        ],
        "time_limit": 2.5,
    }
    data.update(overrides)
    return data


@pytest.fixture()
def c_env(tmp_path):
    from app.database import Base, get_db
    from app.exam_database import ExamBase, get_exam_db
    from app.models import (  # noqa: F401
        coding_question,
        coding_submission,
        user,
    )
    from app.models.user import User
    from app.routes import coding_admin as ca_route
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
    app.include_router(ca_route.router)

    pw_hash = hash_password("SynthCodePass123")
    u_admin = User(name="Admin C", email="adminc@example.com", password=pw_hash, role="superadmin")
    u_rec = User(name="Rec C", email="recc@example.com", password=pw_hash, role="recruiter")
    u_app = User(name="App C", email="appc@example.com", password=pw_hash, role="applicant")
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


def test_coding_admin_auth_matrix_and_no_enumeration(c_env):
    from app.models.coding_question import CodingQuestion
    from app.models.user import User

    c, h_db, e_db, hdr, hdr_expired, u = (
        c_env["client"], c_env["h_db"], c_env["e_db"], c_env["hdr"], c_env["hdr_expired"], c_env["users"]
    )
    q = CodingQuestion(
        title="Existing Secret",
        description="Problem statement",
        difficulty="medium",
        language="python",
        allowed_languages=["python"],
        hidden_test_cases=[{"input": "SECRET_IN", "expected_output": "SECRET_OUT"}],
        time_limit=1.0,
    )
    e_db.add(q)
    e_db.commit()

    endpoints = (
        ("POST", "/coding-questions", _valid_coding_payload()),
        ("GET", "/coding-questions", None),
        ("GET", f"/coding-questions/{q.id}", None),
        ("GET", "/coding-questions/99999", None),
        ("PUT", f"/coding-questions/{q.id}", {"title": "New Title"}),
        ("PUT", "/coding-questions/99999", {"title": "New Title"}),
        ("DELETE", f"/coding-questions/{q.id}", None),
        ("DELETE", "/coding-questions/99999", None),
    )

    for method, path, body in endpoints:
        kw = {"json": body} if body is not None else {}
        assert c.request(method, path, **kw).status_code in (401, 403), path
        assert c.request(method, path, headers={"Authorization": "Bearer bad-jwt"}, **kw).status_code == 401, path
        assert c.request(method, path, headers=hdr_expired(u["admin"]), **kw).status_code == 401, path
        assert c.request(method, path, headers=hdr(u["app"]), **kw).status_code == 403, path
        assert c.request(method, path, headers=hdr(u["rec"]), **kw).status_code == 403, path
        # Spoofed JWT superadmin claim cannot override DB role
        assert c.request(method, path, headers=hdr(u["app"], role="superadmin"), **kw).status_code == 403, path
        assert c.request(method, path, headers=hdr(u["rec"], role="superadmin"), **kw).status_code == 403, path

    # Deleted superadmin rejected with 401
    gone = User(name="Gone", email="gonec@example.com", password=c_env["pw_hash"], role="superadmin")
    h_db.add(gone)
    h_db.commit()
    gone_hdr = hdr(gone)
    h_db.delete(gone)
    h_db.commit()
    assert c.get("/coding-questions", headers=gone_hdr).status_code == 401


def test_coding_create_validation_whitespace_json_limits_and_server_fields(c_env):
    from app.models.coding_question import CodingQuestion
    from app.schemas.coding_schema import (
        MAX_CODING_CONSTRAINTS_LENGTH,
        MAX_CODING_DESCRIPTION_LENGTH,
        MAX_CODING_FORMAT_LENGTH,
        MAX_CODING_SAMPLE_LENGTH,
        MAX_CODING_TITLE_LENGTH,
        MAX_HIDDEN_TEST_CASES,
        MAX_HIDDEN_TEST_CASES_JSON_BYTES,
        MAX_TEST_CASE_FIELD_LENGTH,
        MAX_TIME_LIMIT_SECONDS,
        MIN_TIME_LIMIT_SECONDS,
    )

    c, e_db, hdr, u = c_env["client"], c_env["e_db"], c_env["hdr"], c_env["users"]
    adm_hdr = hdr(u["admin"])

    # Valid creation preserves meaningful whitespace and persists BOTH allowed_languages and language CSV
    with patch.object(e_db, "refresh", wraps=e_db.refresh) as refresh_spy:
        r_ok = c.post("/coding-questions", json=_valid_coding_payload(difficulty="Hard"), headers=adm_hdr)
        assert r_ok.status_code == 201
        # Only pre-commit refresh for created_at (1 call total inside transaction)
        assert refresh_spy.call_count <= 1
    body = r_ok.json()
    assert body["difficulty"] == "hard"
    assert body["allowed_languages"] == ["python", "javascript"]
    assert body["language"] == "python,javascript"
    assert body["sample_input"] == "  1 2  \n"
    assert body["sample_output"] == "3\n"
    assert body["hidden_test_cases"][0] == {"input": "  10 20\n", "expected_output": "30\n"}
    assert body["hidden_test_cases"][1] == {"input": "", "expected_output": ""}
    assert body["created_at"] is not None

    # Exact boundary lengths accepted
    r_bnd = c.post(
        "/coding-questions",
        json=_valid_coding_payload(
            title="T" * MAX_CODING_TITLE_LENGTH,
            description="D" * MAX_CODING_DESCRIPTION_LENGTH,
            input_format="I" * MAX_CODING_FORMAT_LENGTH,
            output_format="O" * MAX_CODING_FORMAT_LENGTH,
            constraints="C" * MAX_CODING_CONSTRAINTS_LENGTH,
            sample_input="S" * MAX_CODING_SAMPLE_LENGTH,
            sample_output="R" * MAX_CODING_SAMPLE_LENGTH,
            hidden_test_cases=[{"input": "x" * MAX_TEST_CASE_FIELD_LENGTH, "expected_output": "y"}],
            time_limit=MAX_TIME_LIMIT_SECONDS,
        ),
        headers=adm_hdr,
    )
    assert r_bnd.status_code == 201
    count_before_invalid = e_db.query(CodingQuestion).count()
    assert count_before_invalid == 2

    # Unknown & server-controlled fields rejected (422)
    for bad_extra in (
        {"id": 99},
        {"created_at": "2020-01-01T00:00:00"},
        {"created_by": u["admin"].user_id},
        {"validation_status": "approved"},
        {"reference_solution": "print(1)"},
        {"starter_code": "def f(): pass"},
        {"memory_limit": 256},
    ):
        assert c.post("/coding-questions", json={**_valid_coding_payload(), **bad_extra}, headers=adm_hdr).status_code == 422

    # Invalid values, JSON shapes, duplicates/conflicts, oversize, languages, resource limits
    invalid_cases = [
        {"title": ""},
        {"title": "   "},
        {"title": "T" * (MAX_CODING_TITLE_LENGTH + 1)},
        {"description": ""},
        {"description": "D" * (MAX_CODING_DESCRIPTION_LENGTH + 1)},
        {"difficulty": "expert"},
        {"allowed_languages": []},
        {"allowed_languages": ["ruby"]},
        {"allowed_languages": ["python", "python"]},
        {"allowed_languages": "python"},
        {"language": "python,ruby"},
        {"language": "python", "allowed_languages": ["java"]},
        {"input_format": "I" * (MAX_CODING_FORMAT_LENGTH + 1)},
        {"output_format": "O" * (MAX_CODING_FORMAT_LENGTH + 1)},
        {"constraints": "C" * (MAX_CODING_CONSTRAINTS_LENGTH + 1)},
        {"sample_input": "S" * (MAX_CODING_SAMPLE_LENGTH + 1)},
        {"sample_output": 123},
        {"hidden_test_cases": "not-a-list"},
        {"hidden_test_cases": [{"input": "1"}]},
        {"hidden_test_cases": [{"input": 1, "expected_output": "1"}]},
        {"hidden_test_cases": [{"input": "1", "expected_output": "1", "is_public": True}]},
        {"hidden_test_cases": [{"input": "a", "expected_output": "b"}, {"input": "a", "expected_output": "b"}]},
        {"hidden_test_cases": [{"input": "a", "expected_output": "b"}, {"input": "a", "expected_output": "c"}]},
        {"hidden_test_cases": [{"input": str(i), "expected_output": "0"} for i in range(MAX_HIDDEN_TEST_CASES + 1)]},
        {"hidden_test_cases": [{"input": "a" * (MAX_TEST_CASE_FIELD_LENGTH + 1), "expected_output": "b"}]},
        {
            "hidden_test_cases": [
                {"input": f"{i}_" + ("a" * 8000), "expected_output": "b" * 2000}
                for i in range((MAX_HIDDEN_TEST_CASES_JSON_BYTES // 10000) + 2)
            ]
        },
        {"time_limit": 0},
        {"time_limit": -1.5},
        {"time_limit": MIN_TIME_LIMIT_SECONDS - 0.05},
        {"time_limit": MAX_TIME_LIMIT_SECONDS + 0.1},
        {"time_limit": True},
        {"time_limit": "2.0"},
    ]
    for patch_data in invalid_cases:
        resp = c.post("/coding-questions", json=_valid_coding_payload(**patch_data), headers=adm_hdr)
        assert resp.status_code == 422, patch_data

    # Confirm zero invalid rows persisted
    assert e_db.query(CodingQuestion).count() == count_before_invalid


def test_coding_listing_detail_legacy_immutability_and_confidentiality(c_env):
    from app.models.coding_question import CodingQuestion
    from app.models.coding_submission import CodingStatus, CodingSubmission
    from app.schemas.coding_schema import CodingQuestionPublic

    c, h_db, e_db, hdr, u = c_env["client"], c_env["h_db"], c_env["e_db"], c_env["hdr"], c_env["users"]
    adm_hdr = hdr(u["admin"])

    q1 = CodingQuestion(
        title="Valid Q",
        description="Valid description",
        difficulty="easy",
        language="python",
        allowed_languages=["python"],
        hidden_test_cases=[{"input": "SECRET_ALPHA", "expected_output": "SECRET_BETA"}],
        time_limit=1.5,
    )
    q_legacy = CodingQuestion(
        title="Legacy Malformed",
        description="Historical malformed test case JSON",
        difficulty="medium",
        language="all",
        allowed_languages=None,
        hidden_test_cases=[{"legacy_key": "kept_visible"}],
        time_limit=0.0,
    )
    e_db.add_all([q1, q_legacy])
    e_db.commit()

    # Cross-DB historical submission referencing q1
    sub = CodingSubmission(
        user_id=u["app"].user_id,
        question_id=q1.id,
        exam_id=101,
        code="print(0)",
        language="python",
        status=CodingStatus.passed,
        score=100.0,
    )
    h_db.add(sub)
    h_db.commit()

    # Deterministic listing includes legacy malformed row & authorized hidden test cases
    listed = c.get("/coding-questions", headers=adm_hdr).json()
    assert [x["id"] for x in listed] == [q1.id, q_legacy.id]
    assert listed[0]["hidden_test_cases"][0]["input"] == "SECRET_ALPHA"
    assert listed[1]["hidden_test_cases"] == [{"legacy_key": "kept_visible"}]
    for item in listed:
        for forbidden in ("password", "password_hash", "token", "acceptance", "usage_count"):
            assert forbidden not in item

    # Detail & missing/invalid ID checks
    assert c.get(f"/coding-questions/{q1.id}", headers=adm_hdr).status_code == 200
    assert c.get("/coding-questions/0", headers=adm_hdr).status_code == 422
    assert c.get("/coding-questions/99999", headers=adm_hdr).status_code == 404

    # Public applicant schema excludes hidden_test_cases & reference solutions
    assert "hidden_test_cases" not in CodingQuestionPublic.model_fields
    assert "reference_solution" not in CodingQuestionPublic.model_fields

    # PUT (edit) and DELETE are disabled (409 existing, 404 missing)
    assert c.put("/coding-questions/99999", json={"title": "Nope"}, headers=adm_hdr).status_code == 404
    assert c.delete("/coding-questions/99999", headers=adm_hdr).status_code == 404
    r_put = c.put(f"/coding-questions/{q1.id}", json={"title": "Mutated", "time_limit": 5.0}, headers=adm_hdr)
    assert r_put.status_code == 409
    assert "disabled" in r_put.json()["detail"].lower()
    r_del = c.delete(f"/coding-questions/{q1.id}", headers=adm_hdr)
    assert r_del.status_code == 409
    assert "disabled" in r_del.json()["detail"].lower()
    r_del_leg = c.delete(f"/coding-questions/{q_legacy.id}", headers=adm_hdr)
    assert r_del_leg.status_code == 409

    # Confirm records & cross-DB submission remain completely unchanged
    e_db.refresh(q1)
    assert q1.title == "Valid Q"
    assert q1.time_limit == 1.5
    assert q1.hidden_test_cases == [{"input": "SECRET_ALPHA", "expected_output": "SECRET_BETA"}]
    assert e_db.query(CodingQuestion).count() == 2
    assert h_db.query(CodingSubmission).filter(CodingSubmission.question_id == q1.id).count() == 1


def test_coding_create_rollback_sanitized_logging_and_rate_limit(c_env, caplog):
    from app.models.coding_question import CodingQuestion
    from app.routes.coding_admin import CODING_QUESTION_CREATE_LIMIT

    c, e_db, hdr, u = c_env["client"], c_env["e_db"], c_env["hdr"], c_env["users"]
    adm_hdr = hdr(u["admin"])

    secret_in = "ULTRA_SECRET_HIDDEN_STDIN_8B13"
    secret_out = "ULTRA_SECRET_HIDDEN_STDOUT_8B13"
    with patch.object(e_db, "commit", side_effect=RuntimeError("RAW_MYSQL_TRACE")):
        resp = c.post(
            "/coding-questions",
            json=_valid_coding_payload(
                hidden_test_cases=[{"input": secret_in, "expected_output": secret_out}]
            ),
            headers=adm_hdr,
        )
    assert resp.status_code == 500
    assert "RAW_MYSQL_TRACE" not in resp.json()["detail"]
    assert secret_in not in resp.json()["detail"]
    assert secret_out not in resp.json()["detail"]
    assert secret_in not in caplog.text
    assert secret_out not in caplog.text
    assert e_db.query(CodingQuestion).count() == 0

    # Reset in-memory limiter window before testing exact 20/60s boundary
    from app.utils import rate_limit
    rate_limit._request_log.clear()

    # Rate limit enforced with Retry-After
    for idx in range(CODING_QUESTION_CREATE_LIMIT):
        r = c.post("/coding-questions", json=_valid_coding_payload(title=f"RL Problem #{idx}"), headers=adm_hdr)
        assert r.status_code == 201
    r_429 = c.post("/coding-questions", json=_valid_coding_payload(title="Too Many"), headers=adm_hdr)
    assert r_429.status_code == 429
    assert "Retry-After" in r_429.headers


def test_step8c1_legacy_nonlist_json_confidentiality_fail_closed_and_validation_sanitization(c_env, monkeypatch):
    monkeypatch.setenv("ASSESSMENT_CODING_ENABLED", "true")
    import asyncio
    from fastapi import FastAPI
    from fastapi.exceptions import RequestValidationError
    from fastapi.responses import JSONResponse
    from fastapi.testclient import TestClient
    from sqlalchemy import text
    from app.database import get_db
    from app.exam_database import get_exam_db
    from app.models.applicant import ApplicantProfile
    from app.models.application import Application
    from app.models.coding_question import CodingQuestion
    from app.models.coding_submission import CodingSubmission
    from app.models.exam import ExamSession, ExamStatus
    from app.models.job import Job
    from app.models.recruiter import RecruiterProfile
    from app.routes import coding_admin as ca_route, coding_exam as ce_route, exam_coding_routes, question_admin as qa_route
    from app.services import judge0_service
    from app.utils.validation_errors import (
        is_confidential_question_admin_path,
        sanitize_question_admin_validation_errors,
    )

    h_db, e_db, hdr, u = c_env["h_db"], c_env["e_db"], c_env["hdr"], c_env["users"]
    adm_hdr = hdr(u["admin"])
    app_hdr = hdr(u["app"])

    # 1. Legacy non-list JSON stays visible on BOTH GET /coding-questions and GET /coding-questions/{id}
    e_db.execute(
        text(
            "INSERT INTO coding_questions (title, description, difficulty, language, allowed_languages, hidden_test_cases, time_limit) "
            "VALUES ('NonList Legacy', 'd', 'medium', 'pascal', '\"pascal\"', '{\"legacy\": \"dict\"}', 99.0)"
        )
    )
    e_db.commit()
    leg = e_db.query(CodingQuestion).filter_by(title="NonList Legacy").first()

    # Build isolated test app including coding_exam, exam_coding_routes, question_admin, and scoped validation sanitizer
    tapp = FastAPI()
    tapp.dependency_overrides[get_db] = lambda: h_db
    tapp.dependency_overrides[get_exam_db] = lambda: e_db

    @tapp.exception_handler(RequestValidationError)
    async def _scoped_handler(request, exc):
        if is_confidential_question_admin_path(request.url.path):
            return JSONResponse(
                status_code=422,
                content={"detail": sanitize_question_admin_validation_errors(exc.errors())},
            )
        return JSONResponse(status_code=422, content={"detail": exc.errors()})

    tapp.include_router(ca_route.router)
    tapp.include_router(qa_route.router)
    tapp.include_router(ce_route.router)
    tapp.include_router(exam_coding_routes.router)
    tc = TestClient(tapp)

    r_list = tc.get("/coding-questions", headers=adm_hdr)
    assert r_list.status_code == 200
    leg_row = [x for x in r_list.json() if x["id"] == leg.id][0]
    assert leg_row["allowed_languages"] == "pascal"
    assert leg_row["hidden_test_cases"] == {"legacy": "dict"}
    r_det = tc.get(f"/coding-questions/{leg.id}", headers=adm_hdr)
    assert r_det.status_code == 200
    assert r_det.json()["hidden_test_cases"] == {"legacy": "dict"}

    # 2. Applicant-safe GET /coding-exam/question omits hidden_test_cases, language, created_at
    q_zero = CodingQuestion(
        title="Empty Cases",
        description="No hidden tests",
        difficulty="easy",
        language="python",
        allowed_languages=["python"],
        hidden_test_cases=[],
        time_limit=1.0,
    )
    e_db.add(q_zero)
    e_db.commit()
    # When only legacy/empty-test-case questions exist, GET /coding-exam/question fails closed (503)
    with patch("app.routes.coding_exam.func.rand", return_value=CodingQuestion.id.asc()):
        assert tc.get("/coding-exam/question", headers=app_hdr).status_code == 503

    # With a usable question present, applicant-safe GET omits hidden_test_cases, language, created_at
    q_usable = CodingQuestion(
        title="Usable Empty IO",
        description="Has valid empty-string hidden test case",
        difficulty="easy",
        language="python",
        allowed_languages=["python"],
        hidden_test_cases=[{"input": "", "expected_output": ""}],
        time_limit=1.0,
    )
    e_db.add(q_usable)
    e_db.commit()
    with patch("app.routes.coding_exam.func.rand", return_value=CodingQuestion.id.asc()):
        r_pub = tc.get("/coding-exam/question", headers=app_hdr)
    assert r_pub.status_code == 200
    assert r_pub.json()["id"] == q_usable.id
    pub_keys = set(r_pub.json().keys())
    assert "hidden_test_cases" not in pub_keys
    assert "language" not in pub_keys
    assert "created_at" not in pub_keys
    assert "allowed_languages" in pub_keys

    # 3. Fail-closed empty/malformed hidden test-case scoring guards (zero Judge0 calls, zero fabricated submissions)
    assert judge0_service.validate_usable_test_cases([]) is False
    assert judge0_service.validate_usable_test_cases({"legacy": "dict"}) is False
    assert judge0_service.validate_usable_test_cases([{"input": 1, "expected_output": "1"}]) is False
    assert judge0_service.validate_usable_test_cases([{"input": "", "expected_output": ""}]) is True
    zero_eval = asyncio.run(judge0_service.submit_code_judge0("print(1)", "python", [], 1.0))
    assert zero_eval["status"] == "error"
    assert zero_eval["score_percentage"] is None

    r_sub_leg = tc.post(
        "/coding-exam/submit",
        json={"question_id": q_zero.id, "code": "print(1)", "language": "python"},
        headers=app_hdr,
    )
    assert r_sub_leg.status_code == 503

    rp = RecruiterProfile(user_id=u["rec"].user_id, company_name="FC Co", company_email="fc@co.org", verification_status=1)
    ap = ApplicantProfile(user_id=u["app"].user_id, skills="Python")
    h_db.add_all([rp, ap])
    h_db.commit()
    job = Job(recruiter_id=rp.recruiter_id, title="FC Job", status=1)
    h_db.add(job)
    h_db.commit()
    app_row = Application(applicant_id=ap.applicant_id, job_id=job.job_id, ats_score=80.0, eligibility_status=1)
    h_db.add(app_row)
    h_db.commit()
    es = ExamSession(application_id=app_row.application_id, status=ExamStatus.in_progress)
    h_db.add(es)
    h_db.commit()

    # On exam submit, q_zero is not the deterministically assigned usable question (q_usable) -> 400, zero writes
    r_sub_int = tc.post(
        "/exam/submit-code",
        json={"exam_id": es.exam_id, "question_id": q_zero.id, "code": "print(1)", "language": "python"},
        headers=app_hdr,
    )
    assert r_sub_int.status_code == 400
    assert h_db.query(CodingSubmission).count() == 0

    # 4. Confidential validation error sanitizer strips sentinel values & preserves loc/safe hints
    assert is_confidential_question_admin_path("/admin/questions") is True
    assert is_confidential_question_admin_path("/coding-questions") is True
    assert is_confidential_question_admin_path("/auth/login") is False
    assert is_confidential_question_admin_path("/admin/users") is False

    mcq_sent = "ULTRA_CONFIDENTIAL_MCQ_SENTINEL"
    code_in = "ULTRA_CONFIDENTIAL_CODE_IN"
    code_out = "ULTRA_CONFIDENTIAL_CODE_OUT"
    r_m422 = tc.post(
        "/admin/questions",
        json={
            "question_text": "Q?",
            "skill_tag": "HTTP",
            "difficulty_level": "easy",
            "question_type": "MCQ",
            "option_a": mcq_sent,
            "option_b": mcq_sent,
            "option_c": "C",
            "option_d": "D",
            "correct_answer": "A",
        },
        headers=adm_hdr,
    )
    assert r_m422.status_code == 422
    assert mcq_sent not in r_m422.text
    assert "input" not in r_m422.json()["detail"][0]
    assert "distinct" in r_m422.json()["detail"][0]["msg"].lower()

    r_c422 = tc.post(
        "/coding-questions",
        json=_valid_coding_payload(
            hidden_test_cases=[
                {"input": code_in, "expected_output": code_out},
                {"input": code_in, "expected_output": "OTHER"},
            ]
        ),
        headers=adm_hdr,
    )
    assert r_c422.status_code == 422
    assert code_in not in r_c422.text
    assert code_out not in r_c422.text
    assert "input" not in r_c422.json()["detail"][0]
    assert "conflicting expected_output" in r_c422.json()["detail"][0]["msg"].lower()
