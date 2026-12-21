"""
utils/interview_time.py
-----------------------
Interim interview scheduling and timezone contract compatible with existing
naive MySQL TIMESTAMP / SQLite DATETIME columns (no schema migration).

Contract:
  - Input timestamps MUST use strict naive 'YYYY-MM-DD HH:MM' format.
  - Offset-bearing strings ('Z', '+HH:MM', '-HH:MM') and ISO 'T' suffixes
    are REJECTED explicitly rather than silently stripping timezone offsets.
  - Authoritative clock & timezone offset:
      1. Optional INTERVIEW_TIMEZONE env var (valid IANA timezone name via ZoneInfo).
      2. Otherwise, on MySQL/MariaDB: actual session offset returned by
         SELECT TIMESTAMPDIFF(MINUTE, UTC_TIMESTAMP(), NOW()).
      3. Otherwise (e.g. isolated SQLite): local server wall-clock offset.
  - Zero hardcoded geographical timezones and zero assumption of UTC.

Limitations:
  Existing TIMESTAMP columns do not store the originating IANA timezone per row.
  A durable timezone-aware schema/API migration remains deferred for later approval.
"""

from datetime import datetime, timedelta, timezone, tzinfo
import logging
import os
import re
from typing import Optional
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

logger = logging.getLogger(__name__)

_STRICT_NAIVE_DATETIME_RE = re.compile(r"^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$")


def format_offset_label(tz: tzinfo, at: Optional[datetime] = None) -> str:
    """Format a timezone offset as e.g. 'UTC+05:30' or 'UTC+00:00'."""
    ref = at or datetime.now(tz)
    offset = ref.utcoffset()
    if offset is None:
        return "UTC+00:00"
    total_minutes = int(round(offset.total_seconds() / 60))
    sign = "+" if total_minutes >= 0 else "-"
    abs_min = abs(total_minutes)
    hours, minutes = divmod(abs_min, 60)
    return f"UTC{sign}{hours:02d}:{minutes:02d}"


def get_authoritative_db_timezone(db: Session) -> tuple[tzinfo, str]:
    """
    Resolve the authoritative server/database timezone without assuming UTC or
    hardcoding any geographical location.
    """
    bind = db.get_bind()
    dialect_name = bind.dialect.name if bind is not None else ""
    mysql_offset_minutes: Optional[int] = None
    if dialect_name in ("mysql", "mariadb"):
        try:
            raw_diff = db.execute(
                text("SELECT TIMESTAMPDIFF(MINUTE, UTC_TIMESTAMP(), NOW())")
            ).scalar()
            if raw_diff is None:
                raise ValueError("Null timezone offset from database")
            mysql_offset_minutes = int(raw_diff)
        except Exception as exc:
            logger.error("[INTERVIEW-TIME] Failed to read MySQL session offset (%s).", type(exc).__name__)
            raise HTTPException(
                status_code=500,
                detail="Unable to verify database timezone for interview scheduling.",
            )

    configured = os.environ.get("INTERVIEW_TIMEZONE", "").strip()
    if configured:
        try:
            zi = ZoneInfo(configured)
        except (ZoneInfoNotFoundError, ValueError) as exc:
            logger.error("[INTERVIEW-TIME] Invalid INTERVIEW_TIMEZONE configuration (%s).", type(exc).__name__)
            raise HTTPException(
                status_code=500,
                detail="Server interview timezone configuration is invalid.",
            )
        if mysql_offset_minutes is not None:
            zi_offset = datetime.now(zi).utcoffset()
            zi_minutes = int(round(zi_offset.total_seconds() / 60)) if zi_offset is not None else 0
            if zi_minutes != mysql_offset_minutes:
                logger.error(
                    "[INTERVIEW-TIME] INTERVIEW_TIMEZONE offset (%d min) conflicts with MySQL session offset (%d min).",
                    zi_minutes,
                    mysql_offset_minutes,
                )
                raise HTTPException(
                    status_code=500,
                    detail="Server interview timezone configuration conflicts with database session timezone.",
                )
        return zi, f"{configured} ({format_offset_label(zi)})"

    if mysql_offset_minutes is not None:
        tz = timezone(timedelta(minutes=mysql_offset_minutes))
        return tz, format_offset_label(tz)

    # SQLite or other local test dialect: use local wall-clock timezone.
    local_tz = datetime.now().astimezone().tzinfo or timezone.utc
    return local_tz, format_offset_label(local_tz)


def get_authoritative_now_naive(db: Session) -> tuple[datetime, str]:
    """Return current naive wall-clock datetime matching DB TIMESTAMP storage + offset label."""
    tz, label = get_authoritative_db_timezone(db)
    now_aware = datetime.now(tz)
    return now_aware.replace(tzinfo=None, microsecond=0), label


def parse_strict_naive_scheduled_time(raw: object, field_label: str = "scheduled_time") -> datetime:
    """
    Parse strictly formatted naive 'YYYY-MM-DD HH:MM' timestamps.
    Explicitly rejects timezone offsets ('Z', '+05:30', '-04:00'), ISO 'T',
    seconds, or invalid calendar dates so offsets are never silently stripped.
    """
    if not isinstance(raw, str):
        raise HTTPException(
            status_code=400,
            detail=f"Invalid {field_label} format. Use 'YYYY-MM-DD HH:MM' without timezone offset.",
        )
    value = raw.strip()
    match = _STRICT_NAIVE_DATETIME_RE.match(value)
    if not match:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Invalid {field_label} format. Use 'YYYY-MM-DD HH:MM' with no timezone offset "
                "(strings with 'Z', offsets, or 'T' are rejected rather than stripped)."
            ),
        )
    try:
        return datetime.strptime(value, "%Y-%m-%d %H:%M")
    except ValueError:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid calendar date or time for {field_label}.",
        )


def format_naive_minute(dt: Optional[datetime]) -> str:
    """Normalize a naive datetime to 'YYYY-MM-DD HH:MM' for equality/display checks."""
    if dt is None:
        return ""
    return dt.replace(second=0, microsecond=0).strftime("%Y-%m-%d %H:%M")


def ensure_scheduled_time_is_future(scheduled_dt: datetime, db: Session) -> str:
    """
    Reject past or current-second scheduling/rescheduling times using the
    authoritative database/server clock. Returns the offset label.
    """
    now_naive, tz_label = get_authoritative_now_naive(db)
    if scheduled_dt <= now_naive:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Interview scheduled_time must be in the future "
                f"(interpreted in server database timezone {tz_label})."
            ),
        )
    return tz_label


def ensure_interview_time_elapsed(interview_dt: Optional[datetime], db: Session) -> str:
    """
    Prevent premature post-interview final decisions before the scheduled
    interview time has elapsed in the authoritative database timezone.
    Does NOT prove attendance occurred; human confirmation is still required.
    """
    now_naive, tz_label = get_authoritative_now_naive(db)
    if interview_dt is None:
        raise HTTPException(
            status_code=409,
            detail="Interview scheduled time is unavailable; cannot verify whether the interview time has elapsed.",
        )
    comparable = interview_dt.replace(tzinfo=None)
    if comparable > now_naive:
        raise HTTPException(
            status_code=409,
            detail=(
                f"Cannot record a final interview decision before the scheduled time "
                f"({format_naive_minute(comparable)} {tz_label}) has elapsed."
            ),
        )
    return tz_label
