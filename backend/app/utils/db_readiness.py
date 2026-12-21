"""
utils/db_readiness.py
---------------------
Read-only database schema inspection, sanitized target formatting, and
authoritative model registration for NextGenRecruit.

Safety guarantees:
  - Never executes DDL (no create_all, ALTER TABLE, DROP TABLE, etc.).
  - Never logs or returns passwords, usernames, query strings, or raw URLs.
  - Never imports optional ML, Whisper, Celery, or Redis stacks.
"""

from __future__ import annotations

import logging
from typing import Any

from sqlalchemy import Engine, MetaData, inspect, text
from sqlalchemy.engine import make_url

logger = logging.getLogger(__name__)

# Expected authoritative table counts (reconciled from backend/app/models/*):
#   Hiring DB (Base):     18 tables
#   Exam DB   (ExamBase):  2 tables
EXPECTED_HIRING_TABLE_COUNT = 18
EXPECTED_EXAM_TABLE_COUNT = 2

# Strict approved local development database initialization targets (Step 6C-2B)
APPROVED_DEV_DATABASES: dict[str, str] = {
    "hiring_db": "nextgen_hiring_dev",
    "exam_db": "nextgen_exam_dev",
}
ALLOWED_LOOPBACK_HOSTS: frozenset[str] = frozenset({"127.0.0.1", "localhost", "::1"})


def register_all_models() -> tuple[MetaData, MetaData]:
    """
    Import all authoritative ORM model modules so Base.metadata and
    ExamBase.metadata contain the complete table definitions.

    Returns (hiring_metadata, exam_metadata).
    Does NOT execute any database queries or DDL.
    """
    from app.database import Base
    from app.exam_database import ExamBase

    # Hiring DB models (18 tables across 17 modules)
    from app.models import (  # noqa: F401
        ai_interview_session,  # ai_interview_sessions, ai_interview_answers
        applicant,             # applicant_profiles
        application,           # applications
        audit_log,             # audit_logs
        behavioral_event,      # behavioral_events
        cheating_score,        # exam_behavioral_metrics
        coding_submission,     # coding_submissions
        exam,                  # exam_sessions
        exam_log,              # exam_logs
        exam_question,         # exam_questions
        interview,             # interviews
        job,                   # jobs
        notification,          # notifications
        recruiter,             # recruiter_profiles
        result,                # results
        token,                 # email_verification_tokens
        user,                  # users
    )

    # Exam DB models (2 tables across 2 modules)
    from app.models import (  # noqa: F401
        coding_question,       # coding_questions
        question_bank,         # question_bank
    )

    return Base.metadata, ExamBase.metadata


def sanitize_db_target(raw_url_or_engine: str | Engine) -> str:
    """
    Format a database target safely without credentials, usernames, or query params.

    Example: 'mysql+pymysql://127.0.0.1:3306/nextgen_hiring_dev'
             'sqlite:///:memory:'
    """
    try:
        url = (
            raw_url_or_engine.url
            if isinstance(raw_url_or_engine, Engine)
            else make_url(str(raw_url_or_engine))
        )
        driver = url.drivername or "unknown"
        if driver.startswith("sqlite"):
            db_name = url.database or ":memory:"
            return f"{driver}:///{db_name}"
        host = url.host or "<unset-host>"
        port = f":{url.port}" if url.port else ""
        database = url.database or "<unset-db>"
        return f"{driver}://{host}{port}/{database}"
    except Exception:
        return "<unparseable-database-target>"


def validate_dev_init_target(
    engine: Engine,
    label: str,
    *,
    allow_sqlite_for_tests: bool = False,
) -> tuple[bool, str]:
    """
    Validate that an initialization target is an explicitly approved local
    development database (never arbitrary remote, staging, or existing DBs).

    Returns (ok, sanitized_reason).
    """
    target = sanitize_db_target(engine)
    url = engine.url
    driver = (url.drivername or "").lower()

    if driver.startswith("sqlite"):
        if allow_sqlite_for_tests:
            return True, f"SQLite test target allowed ({target})."
        return False, f"SQLite target ({target}) is not allowed for MySQL dev initialization."

    if not driver.startswith("mysql"):
        return False, f"Unsupported database driver for {label} ({target})."

    host = (url.host or "").lower()
    if host not in ALLOWED_LOOPBACK_HOSTS:
        return (
            False,
            f"Refusing non-loopback host for {label} ({target}). Only local loopback hosts are allowed.",
        )

    approved_name = APPROVED_DEV_DATABASES.get(label)
    db_name = url.database or ""
    if not approved_name or db_name != approved_name:
        return (
            False,
            f"Refusing unapproved database name for {label} ({target}). "
            f"Expected exact approved development database '{approved_name}'.",
        )

    return True, f"Approved local development target ({target})."


def validate_distinct_dev_targets(targets: list[tuple[str, Engine, MetaData]]) -> tuple[bool, str]:
    """Ensure hiring and exam targets do not resolve to the exact same database."""
    seen: dict[tuple[str, str, int | None, str], str] = {}
    for label, eng, _ in targets:
        url = eng.url
        driver = (url.drivername or "").lower()
        if driver.startswith("sqlite"):
            db_key = (driver, "sqlite", None, url.database or ":memory:")
            if db_key[3] == ":memory:":
                continue
        else:
            host = (url.host or "").lower()
            norm_host = "loopback" if host in ALLOWED_LOOPBACK_HOSTS else host
            db_key = (driver, norm_host, url.port or 3306, (url.database or "").lower())
        if db_key in seen:
            return (
                False,
                f"Refusing initialization: {label} and {seen[db_key]} point to the same database "
                f"({sanitize_db_target(eng)}).",
            )
        seen[db_key] = label
    return True, "All selected database targets are distinct."


def inspect_schema(engine: Engine, metadata: MetaData, label: str) -> dict[str, Any]:
    """
    Inspect a database strictly read-only against the expected SQLAlchemy MetaData.

    NOTE: This table- and column-presence check does NOT establish complete schema
    compatibility. Column types, lengths, indexes, unique constraints, defaults,
    foreign keys, storage engine, charset, and collation must be verified separately.

    Status values:
      - "empty":        Reachable and contains zero tables (eligible for explicit init).
      - "compatible":   Reachable and contains every expected table and column.
      - "incompatible": Reachable, but non-empty with missing tables/columns
                        or unexpected partial state (requires manual migration/review).
      - "unreachable":  Connection/query failed (diagnostic sanitized).
    """
    target = sanitize_db_target(engine)
    expected_tables = sorted(metadata.tables.keys())

    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
            inspector = inspect(conn)
            existing_tables = sorted(inspector.get_table_names())
            existing_set = set(existing_tables)

            missing_tables = [t for t in expected_tables if t not in existing_set]
            missing_columns: dict[str, list[str]] = {}
            for table_name in expected_tables:
                if table_name not in existing_set:
                    continue
                actual_cols = {col["name"] for col in inspector.get_columns(table_name)}
                expected_cols = [col.name for col in metadata.tables[table_name].columns]
                absent = [c for c in expected_cols if c not in actual_cols]
                if absent:
                    missing_columns[table_name] = absent

            if not existing_tables:
                status = "empty"
                diagnostic = (
                    f"{label} ({target}) is empty (0 tables). "
                    "Run explicit initialization via backend/scripts/init_db.py."
                )
            elif not missing_tables and not missing_columns:
                status = "compatible"
                diagnostic = (
                    f"{label} ({target}) schema is compatible "
                    f"({len(expected_tables)} expected tables verified)."
                )
            else:
                status = "incompatible"
                parts: list[str] = []
                if missing_tables:
                    parts.append(f"missing_tables={missing_tables}")
                if missing_columns:
                    parts.append(f"missing_columns={missing_columns}")
                if len(missing_tables) == len(expected_tables) and existing_tables:
                    parts.append(f"unexpected_existing_table_count={len(existing_tables)}")
                diagnostic = (
                    f"{label} ({target}) schema is incompatible — "
                    + "; ".join(parts)
                    + ". Manual migration or review required; automatic DDL is disabled."
                )

            return {
                "label": label,
                "target": target,
                "status": status,
                "expected_table_count": len(expected_tables),
                "existing_table_count": len(existing_tables),
                "missing_tables": missing_tables,
                "missing_columns": missing_columns,
                "diagnostic": diagnostic,
            }
    except Exception as exc:
        err_type = type(exc).__name__
        return {
            "label": label,
            "target": target,
            "status": "unreachable",
            "expected_table_count": len(expected_tables),
            "existing_table_count": 0,
            "missing_tables": expected_tables,
            "missing_columns": {},
            "error_type": err_type,
            "diagnostic": f"{label} ({target}) unreachable ({err_type}).",
        }


def validate_startup_schemas(hiring_engine: Engine, exam_engine: Engine) -> dict[str, Any]:
    """
    Perform non-mutating readiness checks for both hiring and exam databases.
    Never creates, alters, or drops any tables.
    """
    hiring_meta, exam_meta = register_all_models()
    hiring_report = inspect_schema(hiring_engine, hiring_meta, "hiring_db")
    exam_report = inspect_schema(exam_engine, exam_meta, "exam_db")
    ready = (
        hiring_report["status"] == "compatible"
        and exam_report["status"] == "compatible"
    )
    return {
        "ready": ready,
        "hiring_db": hiring_report,
        "exam_db": exam_report,
    }
