"""
Isolated database startup-safety and explicit initialization tests (Step 6C-2A).

Safety guarantees:
  - Never connects to MySQL, Redis, Ollama, Judge0, or HuggingFace.
  - Never reads .env files or real credentials.
  - Uses synthetic dummy MySQL URLs (closed port 127.0.0.1:1) and disposable SQLite DBs.
  - Verifies app.main import performs ZERO DDL, ZERO DB connections, and ZERO ML imports.
"""

from __future__ import annotations

import os
import secrets
import subprocess
import sys
from pathlib import Path
from unittest.mock import patch

from sqlalchemy import Column, Integer, String, create_engine, inspect, text

BACKEND_DIR = Path(__file__).resolve().parent.parent
SCRIPTS_DIR = BACKEND_DIR / "scripts"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

# Synthetic closed-port defaults before any app imports
os.environ.setdefault("DATABASE_URL", "mysql+pymysql://unused:unused@127.0.0.1:1/unused_hiring")
os.environ.setdefault("EXAM_DATABASE_URL", "mysql+pymysql://unused:unused@127.0.0.1:1/unused_exam")
os.environ.setdefault("SECRET_KEY", secrets.token_urlsafe(48))
os.environ.setdefault("ENVIRONMENT", "testing")

EXPECTED_HIRING_TABLES = {
    "ai_interview_answers",
    "ai_interview_sessions",
    "applicant_profiles",
    "applications",
    "audit_logs",
    "behavioral_events",
    "coding_submissions",
    "email_verification_tokens",
    "exam_behavioral_metrics",
    "exam_logs",
    "exam_questions",
    "exam_sessions",
    "interviews",
    "jobs",
    "notifications",
    "recruiter_profiles",
    "results",
    "users",
}
EXPECTED_EXAM_TABLES = {"coding_questions", "question_bank"}


def _fresh_env() -> dict[str, str]:
    env = os.environ.copy()
    env["DATABASE_URL"] = "mysql+pymysql://unused:unused@127.0.0.1:1/unused_hiring"
    env["EXAM_DATABASE_URL"] = "mysql+pymysql://unused:unused@127.0.0.1:1/unused_exam"
    env["SECRET_KEY"] = secrets.token_urlsafe(48)
    env["ENVIRONMENT"] = "testing"
    env["PYTHONPATH"] = str(BACKEND_DIR)
    return env


def test_db_config_and_readiness_import_without_ddl_or_ml():
    code = (
        "import sys; "
        "from app import database, exam_database; "
        "from app.utils import db_readiness; "
        "h, e = db_readiness.register_all_models(); "
        "assert len(h.tables) == 18 and len(e.tables) == 2; "
        "bad = ('numpy','torch','sentence_transformers','pdfplumber','faster_whisper','redis','celery'); "
        "assert not any(m in sys.modules for m in bad), [m for m in bad if m in sys.modules]"
    )
    proc = subprocess.run([sys.executable, "-c", code], env=_fresh_env(), capture_output=True, text=True, check=False)
    assert proc.returncode == 0, f"stderr={proc.stderr}\nstdout={proc.stdout}"


def test_app_main_imports_without_db_connection_ddl_or_ml():
    """Fresh subprocess proves importing app.main runs zero DDL, zero DB connect, zero ML stack."""
    code = (
        "import sys; "
        "import app.main as m; "
        "assert m.app is not None; "
        "assert len(m.app.routes) > 20; "
        "bad = ('numpy','torch','sentence_transformers','pdfplumber','faster_whisper','redis','celery'); "
        "loaded = [x for x in bad if x in sys.modules]; "
        "assert not loaded, f'Unexpected optional deps loaded: {loaded}'"
    )
    proc = subprocess.run([sys.executable, "-c", code], env=_fresh_env(), capture_output=True, text=True, check=False)
    assert proc.returncode == 0, f"stderr={proc.stderr}\nstdout={proc.stdout}"


def test_metadata_separation_and_reconciled_table_inventory():
    from app.utils.db_readiness import register_all_models

    hiring_meta, exam_meta = register_all_models()
    hiring_names = set(hiring_meta.tables.keys())
    exam_names = set(exam_meta.tables.keys())

    assert hiring_names == EXPECTED_HIRING_TABLES
    assert exam_names == EXPECTED_EXAM_TABLES
    assert hiring_names.isdisjoint(exam_names)
    assert "rejection_explanation_json" in hiring_meta.tables["applications"].columns


def test_sanitize_db_target_strips_credentials_and_query():
    from app.utils.db_readiness import sanitize_db_target

    secret_pw = "ULTRA_SECRET_PW_999"
    secret_user = "priv_user_xyz"
    raw = f"mysql+pymysql://{secret_user}:{secret_pw}@127.0.0.1:3306/nextgen_hiring_dev?ssl_ca=/tmp/ca.pem"
    cleaned = sanitize_db_target(raw)

    assert cleaned == "mysql+pymysql://127.0.0.1:3306/nextgen_hiring_dev"
    assert secret_pw not in cleaned
    assert secret_user not in cleaned
    assert "ssl_ca" not in cleaned
    assert sanitize_db_target("not a valid url ://") == "<unparseable-database-target>"
    assert sanitize_db_target("sqlite:///:memory:") == "sqlite:///:memory:"


def test_empty_init_dry_run_apply_and_idempotent_noop(tmp_path):
    import init_db
    from app.utils.db_readiness import inspect_schema, register_all_models

    hiring_meta, exam_meta = register_all_models()
    h_engine = create_engine(f"sqlite:///{(tmp_path / 'hiring.db').as_posix()}")
    e_engine = create_engine(f"sqlite:///{(tmp_path / 'exam.db').as_posix()}")
    try:
        # Dry run performs zero DDL
        assert inspect_schema(h_engine, hiring_meta, "hiring_db")["status"] == "empty"
        dry_h = init_db.initialize_database(h_engine, hiring_meta, "hiring_db", dry_run=True, environment="development", allow_sqlite_for_tests=True)
        assert dry_h["action"] == "inspect_only" and dry_h["ok"] is True
        assert inspect(h_engine).get_table_names() == []

        # Explicit apply creates all 18 + 2 tables
        res_h = init_db.initialize_database(h_engine, hiring_meta, "hiring_db", dry_run=False, environment="development", allow_sqlite_for_tests=True)
        res_e = init_db.initialize_database(e_engine, exam_meta, "exam_db", dry_run=False, environment="development", allow_sqlite_for_tests=True)
        assert res_h["action"] == "initialized" and res_h["ok"] is True
        assert res_e["action"] == "initialized" and res_e["ok"] is True
        assert set(inspect(h_engine).get_table_names()) == EXPECTED_HIRING_TABLES
        assert set(inspect(e_engine).get_table_names()) == EXPECTED_EXAM_TABLES

        # Insert synthetic record and confirm repeated init is a safe no-op keeping rows intact
        with h_engine.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO users (name, email, password, role) "
                    "VALUES ('Synth', 'synth@example.com', 'hash', 'applicant')"
                )
            )
        repeat_h = init_db.initialize_database(h_engine, hiring_meta, "hiring_db", dry_run=False, environment="development", allow_sqlite_for_tests=True)
        assert repeat_h["action"] == "noop_compatible" and repeat_h["ok"] is True
        with h_engine.connect() as conn:
            count = conn.execute(text("SELECT COUNT(*) FROM users")).scalar_one()
        assert count == 1
    finally:
        h_engine.dispose()
        e_engine.dispose()


def test_partial_schema_and_missing_column_refused_without_alter(tmp_path):
    import init_db
    from app.utils.db_readiness import register_all_models

    hiring_meta, _ = register_all_models()
    # 1. Partial DB (only 'users' table created)
    partial_engine = create_engine(f"sqlite:///{(tmp_path / 'partial.db').as_posix()}")
    # 2. Full tables except applications.rejection_explanation_json dropped/omitted
    legacy_engine = create_engine(f"sqlite:///{(tmp_path / 'legacy.db').as_posix()}")
    try:
        hiring_meta.tables["users"].create(bind=partial_engine)
        res_partial = init_db.initialize_database(
            partial_engine, hiring_meta, "hiring_db", dry_run=False, environment="development", allow_sqlite_for_tests=True
        )
        assert res_partial["action"] == "refused" and res_partial["ok"] is False
        assert res_partial["report"]["status"] == "incompatible"
        assert "applications" in res_partial["report"]["missing_tables"]
        # Must NOT have silently created missing tables
        assert inspect(partial_engine).get_table_names() == ["users"]

        # Create every hiring table, then recreate 'applications' without rejection_explanation_json
        hiring_meta.create_all(bind=legacy_engine)
        with legacy_engine.begin() as conn:
            conn.execute(text("DROP TABLE applications"))
            conn.execute(
                text(
                    "CREATE TABLE applications ("
                    "application_id INTEGER PRIMARY KEY, "
                    "applicant_id INTEGER, job_id INTEGER, "
                    "ats_score FLOAT, eligibility_status INTEGER, "
                    "recruiter_decision VARCHAR(20), applied_at TIMESTAMP)"
                )
            )
            conn.execute(text("INSERT INTO applications (application_id, ats_score, eligibility_status) VALUES (1, 50.0, 1)"))

        res_legacy = init_db.initialize_database(
            legacy_engine, hiring_meta, "hiring_db", dry_run=False, environment="development", allow_sqlite_for_tests=True
        )
        assert res_legacy["action"] == "refused" and res_legacy["ok"] is False
        assert res_legacy["report"]["missing_columns"]["applications"] == ["rejection_explanation_json"]
        # Confirm NO ALTER TABLE occurred and existing row survived
        actual_cols = {c["name"] for c in inspect(legacy_engine).get_columns("applications")}
        assert "rejection_explanation_json" not in actual_cols
        with legacy_engine.connect() as conn:
            assert conn.execute(text("SELECT COUNT(*) FROM applications")).scalar_one() == 1
    finally:
        partial_engine.dispose()
        legacy_engine.dispose()


def test_unexpected_tables_in_uninitialized_db_refused(tmp_path):
    import init_db
    from app.utils.db_readiness import register_all_models

    _, exam_meta = register_all_models()
    eng = create_engine(f"sqlite:///{(tmp_path / 'misc.db').as_posix()}")
    try:
        with eng.begin() as conn:
            conn.execute(text("CREATE TABLE unrelated_legacy_table (id INTEGER PRIMARY KEY)"))
        res = init_db.initialize_database(eng, exam_meta, "exam_db", dry_run=False, environment="development", allow_sqlite_for_tests=True)
        assert res["action"] == "refused" and res["ok"] is False
        assert res["report"]["status"] == "incompatible"
        assert inspect(eng).get_table_names() == ["unrelated_legacy_table"]
    finally:
        eng.dispose()


def test_production_environment_blocks_init(tmp_path):
    import init_db
    from app.utils.db_readiness import register_all_models

    _, exam_meta = register_all_models()
    eng = create_engine(f"sqlite:///{(tmp_path / 'prod_guard.db').as_posix()}")
    try:
        res = init_db.initialize_database(eng, exam_meta, "exam_db", dry_run=False, environment="production", allow_sqlite_for_tests=True)
        assert res["action"] == "refused" and res["ok"] is False
        assert "production" in res["message"].lower()
        assert inspect(eng).get_table_names() == []
    finally:
        eng.dispose()


def test_unreachable_db_diagnostic_hides_secrets():
    from app.utils.db_readiness import inspect_schema, register_all_models

    _, exam_meta = register_all_models()
    secret_pw = "FAKE_SECRET_DO_NOT_LEAK_777"
    fake_url = f"mysql+pymysql://fakeuser:{secret_pw}@127.0.0.1:1/nextgen_exam_dev"
    eng = create_engine(fake_url, connect_args={"connect_timeout": 1})
    try:
        report = inspect_schema(eng, exam_meta, "exam_db")
        assert report["status"] == "unreachable"
        assert secret_pw not in report["diagnostic"]
        assert "fakeuser" not in report["diagnostic"]
        assert secret_pw not in report["target"]
    finally:
        eng.dispose()


def test_main_lifespan_and_ready_endpoint_sanitized_and_non_mutating(tmp_path):
    from fastapi.testclient import TestClient
    import app.main as main_mod
    from app.utils.db_readiness import register_all_models

    hiring_meta, exam_meta = register_all_models()
    h_eng = create_engine(f"sqlite:///{(tmp_path / 'ready_h.db').as_posix()}", connect_args={"check_same_thread": False})
    e_eng = create_engine(f"sqlite:///{(tmp_path / 'ready_e.db').as_posix()}", connect_args={"check_same_thread": False})
    try:
        # 1. Empty DBs: lifespan runs, MUST NOT create tables; /ready returns 503
        with (
            patch.object(main_mod, "engine", h_eng),
            patch.object(main_mod, "exam_engine", e_eng),
        ):
            with TestClient(main_mod.app) as client:
                r_empty = client.get("/ready")
                assert r_empty.status_code == 503
                body = r_empty.json()
                assert body["ready"] is False
                assert body["checks"]["database"] == "empty"
                assert body["checks"]["exam_database"] == "empty"
                assert inspect(h_eng).get_table_names() == []
                assert inspect(e_eng).get_table_names() == []

        # 2. Initialize explicitly -> /ready returns 200
        hiring_meta.create_all(bind=h_eng)
        exam_meta.create_all(bind=e_eng)
        with (
            patch.object(main_mod, "engine", h_eng),
            patch.object(main_mod, "exam_engine", e_eng),
        ):
            with TestClient(main_mod.app) as client:
                r_ok = client.get("/ready")
                assert r_ok.status_code == 200
                assert r_ok.json()["ready"] is True

        # 3. Simulated connection exception carrying a secret -> sanitized 503 (zero leak)
        secret_pw = "SIMULATED_LEAK_GUARD_555"
        with (
            patch.object(main_mod, "engine", h_eng),
            patch.object(main_mod, "exam_engine", e_eng),
            patch.object(h_eng, "connect", side_effect=RuntimeError(f"Access denied for password={secret_pw}")),
        ):
            with TestClient(main_mod.app) as client:
                r_err = client.get("/ready")
                assert r_err.status_code == 503
                assert secret_pw not in r_err.text
                assert r_err.json()["checks"]["database"] == "unreachable"
    finally:
        h_eng.dispose()
        e_eng.dispose()


def test_migrate_interview_import_safe_and_no_hardcoded_password():
    """Importing migrate_interview must not connect, alter schemas, or contain hardcoded credentials."""
    code = (
        "import sys; "
        "import app.scripts.migrate_interview as mig; "
        "assert mig.run_migration(apply=False) == 0; "
        "assert 'pymysql' not in sys.modules"
    )
    proc = subprocess.run([sys.executable, "-c", code], env=_fresh_env(), capture_output=True, text=True, check=False)
    assert proc.returncode == 0, f"stderr={proc.stderr}"

    src = (BACKEND_DIR / "app" / "scripts" / "migrate_interview.py").read_text(encoding="utf-8")
    assert "password='" not in src and 'password="' not in src
    assert "DB_PASSWORD" in src and "--apply" in src


def test_redis_config_sanitizes_url_without_credentials():
    from app.config.redis_config import sanitize_redis_url

    secret = "REDIS_ULTRA_SECRET_456"
    raw = f"redis://sentinel_user:{secret}@127.0.0.1:6379/2?ssl=true"
    cleaned = sanitize_redis_url(raw)
    assert cleaned == "redis://127.0.0.1:6379/2"
    assert secret not in cleaned
    assert "sentinel_user" not in cleaned
    assert "ssl=" not in cleaned


def test_dev_init_target_safeguards_loopback_name_and_distinct():
    from app.utils.db_readiness import (
        register_all_models,
        validate_dev_init_target,
        validate_distinct_dev_targets,
    )

    h_meta, e_meta = register_all_models()
    e_ok_h = create_engine("mysql+pymysql://u:p@127.0.0.1:3306/nextgen_hiring_dev")
    e_ok_e = create_engine("mysql+pymysql://u:p@localhost:3306/nextgen_exam_dev")
    e_remote = create_engine("mysql+pymysql://u:p@10.0.0.5:3306/nextgen_hiring_dev")
    e_legacy = create_engine("mysql+pymysql://u:p@127.0.0.1:3306/hiringdatabase")
    e_same = create_engine("mysql+pymysql://u:p@127.0.0.1:3306/nextgen_hiring_dev")
    e_sqlite = create_engine("sqlite:///:memory:")
    try:
        assert validate_dev_init_target(e_ok_h, "hiring_db")[0] is True
        assert validate_dev_init_target(e_ok_e, "exam_db")[0] is True
        assert validate_dev_init_target(e_remote, "hiring_db")[0] is False
        assert validate_dev_init_target(e_legacy, "hiring_db")[0] is False
        assert validate_dev_init_target(e_ok_h, "exam_db")[0] is False
        assert validate_dev_init_target(e_sqlite, "hiring_db", allow_sqlite_for_tests=False)[0] is False
        assert validate_dev_init_target(e_sqlite, "hiring_db", allow_sqlite_for_tests=True)[0] is True

        assert validate_distinct_dev_targets([("hiring_db", e_ok_h, h_meta), ("exam_db", e_ok_e, e_meta)])[0] is True
        assert validate_distinct_dev_targets([("hiring_db", e_ok_h, h_meta), ("exam_db", e_same, e_meta)])[0] is False
    finally:
        for eng in (e_ok_h, e_ok_e, e_remote, e_legacy, e_same, e_sqlite):
            eng.dispose()


def test_two_phase_preflight_blocks_partial_cross_db_apply(tmp_path):
    """If exam_db is incompatible, hiring_db must NOT be initialized either."""
    import init_db
    from app.utils.db_readiness import register_all_models

    h_meta, e_meta = register_all_models()
    h_eng = create_engine(f"sqlite:///{(tmp_path / 'pf_h.db').as_posix()}")
    e_eng = create_engine(f"sqlite:///{(tmp_path / 'pf_e.db').as_posix()}")
    try:
        # Make exam_db incompatible (unexpected table)
        with e_eng.begin() as conn:
            conn.execute(text("CREATE TABLE legacy_blocker (id INTEGER PRIMARY KEY)"))

        ok, results = init_db.initialize_targets(
            [("hiring_db", h_eng, h_meta), ("exam_db", e_eng, e_meta)],
            dry_run=False,
            environment="development",
            allow_sqlite_for_tests=True,
        )
        assert ok is False
        assert any(r["action"] == "refused" for r in results)
        # Crucial assertion: hiring_db remained completely EMPTY (0 tables)!
        assert inspect(h_eng).get_table_names() == []
        assert inspect(e_eng).get_table_names() == ["legacy_blocker"]
    finally:
        h_eng.dispose()
        e_eng.dispose()
