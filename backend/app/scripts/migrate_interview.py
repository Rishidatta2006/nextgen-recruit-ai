"""
scripts/migrate_interview.py
----------------------------
Legacy one-off migration script to add 'decision' and 'feedback' columns to
the 'interviews' table on older databases.

NOTE:
  - Importing this module NEVER connects to a database or executes DDL.
  - All credentials must be supplied via environment variables (no defaults).
  - Run explicitly only when needed:
        python backend/app/scripts/migrate_interview.py --apply
  - Required environment variables: DB_HOST, DB_USER, DB_PASSWORD, DB_NAME
    (optional: DB_PORT, defaults to 3306).
  - Never pass passwords as CLI arguments or commit them to source control.
"""

from __future__ import annotations

import argparse
import os
import sys

REQUIRED_ENV_VARS = ("DB_HOST", "DB_USER", "DB_PASSWORD", "DB_NAME")


def _load_connection_config() -> dict[str, object]:
    missing = [name for name in REQUIRED_ENV_VARS if not os.environ.get(name)]
    if missing:
        raise RuntimeError(
            f"Missing required environment variables for migration: {', '.join(missing)}"
        )

    raw_port = os.environ.get("DB_PORT", "3306")
    try:
        port = int(raw_port)
    except ValueError as exc:
        raise RuntimeError("DB_PORT must be an integer.") from exc

    return {
        "host": os.environ["DB_HOST"],
        "port": port,
        "user": os.environ["DB_USER"],
        "password": os.environ["DB_PASSWORD"],
        "database": os.environ["DB_NAME"],
    }


def run_migration(*, apply: bool = False) -> int:
    if not apply:
        print(
            "[DRY-RUN] Legacy migration add 'interviews.decision' and "
            "'interviews.feedback'. Re-run with --apply to execute explicitly."
        )
        return 0

    if os.environ.get("ENVIRONMENT", "development").lower() == "production":
        print("[REFUSED] Automatic execution blocked when ENVIRONMENT=production.", file=sys.stderr)
        return 1

    import pymysql

    cfg = _load_connection_config()
    connection = pymysql.connect(
        host=str(cfg["host"]),
        port=int(cfg["port"]),
        user=str(cfg["user"]),
        password=str(cfg["password"]),
        database=str(cfg["database"]),
        cursorclass=pymysql.cursors.DictCursor,
    )
    try:
        with connection.cursor() as cursor:
            for col_name, ddl in (
                ("decision", "ALTER TABLE interviews ADD COLUMN decision VARCHAR(50) NULL;"),
                ("feedback", "ALTER TABLE interviews ADD COLUMN feedback TEXT NULL;"),
            ):
                try:
                    cursor.execute(ddl)
                    print(f"Added column '{col_name}'.")
                except Exception as exc:
                    print(f"Skipping '{col_name}' ({type(exc).__name__}).")
        connection.commit()
    finally:
        connection.close()
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Explicit legacy migration for interviews.decision / interviews.feedback."
    )
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Execute ALTER TABLE statements explicitly (default is dry-run).",
    )
    args = parser.parse_args(argv)
    try:
        return run_migration(apply=args.apply)
    except Exception as exc:
        print(f"[ERROR] Migration failed ({type(exc).__name__}).", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
