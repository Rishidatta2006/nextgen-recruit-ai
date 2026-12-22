"""
scripts/migrate_exam_lifecycle.py
---------------------------------
Explicit, additive, dry-run-by-default migration script for the minimal
Step 9B-2.1 columns on hiring_db.exam_sessions:

  - assigned_coding_question_id  INT NULL
  - assessment_phase             VARCHAR(20) NOT NULL DEFAULT 'mcq'
  - expires_at                   TIMESTAMP NULL DEFAULT NULL
  - extra_time_minutes           INT NOT NULL DEFAULT 0

Safety rules:
  - Dry-run by default: prints planned statements without executing DDL.
  - Requires explicit --apply flag to execute ALTER TABLE statements.
  - Enforces validate_dev_init_target() so only explicitly approved local
    development databases (nextgen_hiring_dev on loopback) can be migrated.
  - Additive only: never drops columns, never modifies ExamStatus ENUM,
    never touches exam_db, never seeds or rewrites rows beyond SQL defaults.
  - Do NOT run --apply against real MySQL without explicit operator approval.

Usage (from backend/):
  python -m app.scripts.migrate_exam_lifecycle           # dry-run
  python -m app.scripts.migrate_exam_lifecycle --apply   # execute (approved dev DB only)
"""

from __future__ import annotations

import argparse
import sys
from typing import Any

from sqlalchemy import Engine, inspect, text

from app.utils.db_readiness import sanitize_db_target, validate_dev_init_target

# Exact ordered additive column definitions for hiring_db.exam_sessions.
# Compatible with MySQL 8.0 and SQLite test verification.
LIFECYCLE_COLUMNS: tuple[tuple[str, str, str], ...] = (
    (
        "assigned_coding_question_id",
        "INT NULL DEFAULT NULL",
        "INTEGER NULL DEFAULT NULL",
    ),
    (
        "assessment_phase",
        "VARCHAR(20) NOT NULL DEFAULT 'mcq'",
        "VARCHAR(20) NOT NULL DEFAULT 'mcq'",
    ),
    (
        "expires_at",
        "TIMESTAMP NULL DEFAULT NULL",
        "TIMESTAMP NULL DEFAULT NULL",
    ),
    (
        "extra_time_minutes",
        "INT NOT NULL DEFAULT 0",
        "INTEGER NOT NULL DEFAULT 0",
    ),
)


def plan_exam_lifecycle_migration(engine: Engine) -> dict[str, Any]:
    """
    Inspect exam_sessions read-only and compute missing additive ALTER TABLE
    statements without executing any DDL.
    """
    inspector = inspect(engine)
    target = sanitize_db_target(engine)
    dialect = engine.dialect.name

    if "exam_sessions" not in inspector.get_table_names():
        return {
            "target": target,
            "table_exists": False,
            "missing_columns": [],
            "statements": [],
            "compatible": False,
            "reason": "Table 'exam_sessions' does not exist in target database.",
        }

    existing_cols = {col["name"] for col in inspector.get_columns("exam_sessions")}
    missing: list[str] = []
    statements: list[str] = []

    for col_name, mysql_def, sqlite_def in LIFECYCLE_COLUMNS:
        if col_name not in existing_cols:
            col_def = sqlite_def if dialect == "sqlite" else mysql_def
            missing.append(col_name)
            statements.append(f"ALTER TABLE exam_sessions ADD COLUMN {col_name} {col_def};")

    return {
        "target": target,
        "table_exists": True,
        "missing_columns": missing,
        "statements": statements,
        "compatible": len(missing) == 0,
        "reason": "Schema already up to date." if not missing else f"{len(missing)} additive column(s) missing.",
    }


def apply_exam_lifecycle_migration(
    engine: Engine,
    *,
    apply: bool = False,
    allow_sqlite_for_tests: bool = False,
) -> dict[str, Any]:
    """
    Inspect and optionally apply the additive exam_sessions migration.
    Refuses non-approved targets before executing any DDL.
    """
    ok, reason = validate_dev_init_target(
        engine,
        "hiring_db",
        allow_sqlite_for_tests=allow_sqlite_for_tests,
    )
    if not ok:
        raise RuntimeError(f"Migration target refused: {reason}")

    plan = plan_exam_lifecycle_migration(engine)
    if not plan["table_exists"]:
        raise RuntimeError(plan["reason"])

    if not apply or not plan["statements"]:
        return {**plan, "applied": False}

    with engine.begin() as conn:
        for stmt in plan["statements"]:
            conn.execute(text(stmt.rstrip(";")))

    post = plan_exam_lifecycle_migration(engine)
    return {**post, "applied": True, "executed_statements": plan["statements"]}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Additive migration for exam_sessions lifecycle fields.")
    parser.add_argument("--apply", action="store_true", help="Execute planned ALTER TABLE statements.")
    args = parser.parse_args(argv)

    from dotenv import load_dotenv

    load_dotenv()
    from app.database import engine

    try:
        result = apply_exam_lifecycle_migration(engine, apply=args.apply)
    except Exception as exc:
        print(f"[ERROR] {exc}", file=sys.stderr)
        return 1

    mode = "APPLY" if args.apply else "DRY-RUN"
    print(f"[{mode}] target={result['target']} compatible={result['compatible']}")
    if result.get("applied"):
        for stmt in result.get("executed_statements", []):
            print(f"[EXECUTED] {stmt}")
    elif result.get("statements"):
        for stmt in result["statements"]:
            print(f"[PLANNED] {stmt}")
    else:
        print("[OK] No additive columns required.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
