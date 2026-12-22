"""
scripts/init_db.py
------------------
Explicit, non-destructive database initializer for NextGenRecruit development
environments.

Safety guarantees:
  - Must be invoked explicitly by an operator (never imported by API startup).
  - Default mode is read-only inspection (--dry-run); pass --apply to initialize
    completely empty databases.
  - Refuses to run when ENVIRONMENT=production (automatic/scripted prod init blocked).
  - Refuses to mutate partially initialized or incompatible databases (no silent repair,
    no ALTER TABLE, no DROP TABLE, no DROP DATABASE, no row deletion).
  - Never prints usernames, passwords, query strings, or full connection URLs.
  - Note: MySQL DDL is generally NOT rollback-safe (implicit commits occur per table).
    If initialization fails mid-way, inspect the database before re-running.

Usage:
  Inspect only (read-only):
    python backend/scripts/init_db.py --dry-run

  Initialize empty development databases:
    python backend/scripts/init_db.py --apply

  Target one database only:
    python backend/scripts/init_db.py --target hiring --dry-run
    python backend/scripts/init_db.py --target exam --apply
"""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path
from typing import Any

from sqlalchemy import Engine, MetaData

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))


def initialize_database(
    engine: Engine,
    metadata: MetaData,
    label: str,
    *,
    dry_run: bool = True,
    environment: str | None = None,
    allow_sqlite_for_tests: bool = False,
) -> dict[str, Any]:
    """
    Inspect and optionally initialize a single empty approved development database
    using SQLAlchemy metadata.

    NOTE:
      - Table/column inspection alone does NOT verify column types, lengths,
        indexes, unique constraints, defaults, foreign keys, engine, or collation.
      - MySQL DDL is NOT rollback-safe (implicit commits occur per table).

    Returns a structured sanitized result dict with keys:
      action: "inspect_only" | "noop_compatible" | "initialized" | "refused" | "failed"
      ok: bool
      report: inspection dict before action
      message: sanitized human-readable status message
    """
    from app.utils.db_readiness import (
        inspect_schema,
        sanitize_db_target,
        validate_dev_init_target,
    )

    env = (environment if environment is not None else os.environ.get("ENVIRONMENT", "development")).lower()
    target = sanitize_db_target(engine)
    report = inspect_schema(engine, metadata, label)

    if dry_run:
        target_ok, target_reason = validate_dev_init_target(
            engine, label, allow_sqlite_for_tests=allow_sqlite_for_tests
        )
        prefix = "[DRY-RUN]" if target_ok else f"[DRY-RUN WARNING: {target_reason}]"
        return {
            "label": label,
            "target": target,
            "action": "inspect_only",
            "ok": report["status"] in ("empty", "compatible") and target_ok,
            "report": report,
            "message": f"{prefix} {report['diagnostic']}",
        }

    if env == "production":
        return {
            "label": label,
            "target": target,
            "action": "refused",
            "ok": False,
            "report": report,
            "message": (
                f"[REFUSED] Initialization of {label} ({target}) is blocked when "
                "ENVIRONMENT=production. Use reviewed migrations for production."
            ),
        }

    target_ok, target_reason = validate_dev_init_target(
        engine, label, allow_sqlite_for_tests=allow_sqlite_for_tests
    )
    if not target_ok:
        return {
            "label": label,
            "target": target,
            "action": "refused",
            "ok": False,
            "report": report,
            "message": f"[REFUSED] {target_reason}",
        }

    if report["status"] == "compatible":
        return {
            "label": label,
            "target": target,
            "action": "noop_compatible",
            "ok": True,
            "report": report,
            "message": f"[NO-OP] {report['diagnostic']} No changes made.",
        }

    if report["status"] == "incompatible":
        return {
            "label": label,
            "target": target,
            "action": "refused",
            "ok": False,
            "report": report,
            "message": (
                f"[REFUSED] {report['diagnostic']} "
                "Refusing to alter or repair existing schema automatically."
            ),
        }

    if report["status"] == "unreachable":
        return {
            "label": label,
            "target": target,
            "action": "failed",
            "ok": False,
            "report": report,
            "message": f"[FAILED] {report['diagnostic']}",
        }

    # status == "empty": safe to invoke metadata.create_all once for this new DB.
    # NOTE: MySQL DDL is not rollback-safe; verify state if an error interrupts creation.
    try:
        metadata.create_all(bind=engine, checkfirst=True)
    except Exception as exc:
        err_type = type(exc).__name__
        return {
            "label": label,
            "target": target,
            "action": "failed",
            "ok": False,
            "report": report,
            "message": (
                f"[FAILED] Initialization of {label} ({target}) failed ({err_type}). "
                "Note: MySQL DDL is not rollback-safe; inspect the target database before retrying."
            ),
        }

    post_report = inspect_schema(engine, metadata, label)
    ok = post_report["status"] == "compatible"
    return {
        "label": label,
        "target": target,
        "action": "initialized" if ok else "failed",
        "ok": ok,
        "report": post_report,
        "message": (
            f"[INITIALIZED] {label} ({target}) created "
            f"{post_report['expected_table_count']} expected tables."
            if ok
            else f"[FAILED] Post-init verification failed: {post_report['diagnostic']}"
        ),
    }


def initialize_targets(
    targets: list[tuple[str, Engine, MetaData]],
    *,
    dry_run: bool = True,
    environment: str | None = None,
    allow_sqlite_for_tests: bool = False,
) -> tuple[bool, list[dict[str, Any]]]:
    """
    Two-phase initializer: validate & inspect ALL selected targets BEFORE
    applying DDL to any target, preventing partial cross-DB initialization.
    """
    from app.utils.db_readiness import (
        inspect_schema,
        sanitize_db_target,
        validate_dev_init_target,
        validate_distinct_dev_targets,
    )

    distinct_ok, distinct_reason = validate_distinct_dev_targets(targets)
    if not distinct_ok:
        return False, [
            {
                "label": "targets",
                "target": "<multiple>",
                "action": "refused",
                "ok": False,
                "report": None,
                "message": f"[REFUSED] {distinct_reason}",
            }
        ]

    # Phase 1: preflight validation + read-only inspection on EVERY target
    preflight_results: list[dict[str, Any]] = []
    env = (environment if environment is not None else os.environ.get("ENVIRONMENT", "development")).lower()
    preflight_ok = True
    for label, eng, meta in targets:
        target = sanitize_db_target(eng)
        target_ok, target_reason = validate_dev_init_target(
            eng, label, allow_sqlite_for_tests=allow_sqlite_for_tests
        )
        report = inspect_schema(eng, meta, label)
        if dry_run:
            ok = report["status"] in ("empty", "compatible") and target_ok
            prefix = "[DRY-RUN]" if target_ok else f"[DRY-RUN REFUSED: {target_reason}]"
            preflight_results.append(
                {
                    "label": label,
                    "target": target,
                    "action": "inspect_only",
                    "ok": ok,
                    "report": report,
                    "message": f"{prefix} {report['diagnostic']}",
                }
            )
            if not ok:
                preflight_ok = False
        else:
            if env == "production":
                preflight_results.append(
                    {
                        "label": label,
                        "target": target,
                        "action": "refused",
                        "ok": False,
                        "report": report,
                        "message": f"[REFUSED] Initialization blocked when ENVIRONMENT=production ({target}).",
                    }
                )
                preflight_ok = False
            elif not target_ok:
                preflight_results.append(
                    {
                        "label": label,
                        "target": target,
                        "action": "refused",
                        "ok": False,
                        "report": report,
                        "message": f"[REFUSED] {target_reason}",
                    }
                )
                preflight_ok = False
            elif report["status"] not in ("empty", "compatible"):
                preflight_results.append(
                    {
                        "label": label,
                        "target": target,
                        "action": "refused" if report["status"] == "incompatible" else "failed",
                        "ok": False,
                        "report": report,
                        "message": f"[PREFLIGHT FAILED] {report['diagnostic']}",
                    }
                )
                preflight_ok = False

    if dry_run or not preflight_ok:
        return preflight_ok, preflight_results

    # Phase 2: apply strictly to preflight-verified targets
    results: list[dict[str, Any]] = []
    all_ok = True
    for label, eng, meta in targets:
        res = initialize_database(
            eng,
            meta,
            label,
            dry_run=False,
            environment=env,
            allow_sqlite_for_tests=allow_sqlite_for_tests,
        )
        results.append(res)
        if not res["ok"]:
            all_ok = False
            break
    return all_ok, results


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Explicit non-destructive NextGenRecruit development database initializer."
    )
    mode_group = parser.add_mutually_exclusive_group()
    mode_group.add_argument(
        "--dry-run",
        "--inspect",
        dest="dry_run",
        action="store_true",
        help="Read-only schema inspection only (default).",
    )
    mode_group.add_argument(
        "--apply",
        action="store_true",
        help="Initialize completely empty approved local dev databases (never alters/drops existing).",
    )
    parser.add_argument(
        "--target",
        choices=("all", "hiring", "exam"),
        default="all",
        help="Select which database metadata to inspect or initialize.",
    )
    args = parser.parse_args(argv)
    dry_run = not args.apply

    try:
        from app.utils.db_readiness import register_all_models
        hiring_meta, exam_meta = register_all_models()
    except Exception as exc:
        print(f"[ERROR] Failed to load model metadata ({type(exc).__name__}).", file=sys.stderr)
        return 2

    targets: list[tuple[str, Any, MetaData]] = []
    if args.target in ("all", "hiring"):
        from app.database import engine as hiring_engine
        targets.append(("hiring_db", hiring_engine, hiring_meta))
    if args.target in ("all", "exam"):
        from app.exam_database import exam_engine
        targets.append(("exam_db", exam_engine, exam_meta))

    all_ok, results = initialize_targets(
        targets,
        dry_run=dry_run,
        allow_sqlite_for_tests=False,
    )
    for res in results:
        print(res["message"])

    return 0 if all_ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
