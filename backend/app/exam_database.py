"""
exam_database.py
----------------
Secondary MySQL database connection for examdatabase (question bank).
All connection parameters are loaded from environment variables.

Required environment variable:
  EXAM_DATABASE_URL   — full MySQL connection string
                        e.g. mysql+pymysql://appuser:password@localhost/examdatabase
"""

import os
import logging
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker, declarative_base

logger = logging.getLogger(__name__)

EXAM_DATABASE_URL: str = os.environ.get("EXAM_DATABASE_URL", "")
if not EXAM_DATABASE_URL:
    raise RuntimeError(
        "EXAM_DATABASE_URL environment variable is not set. "
        "Example: EXAM_DATABASE_URL=mysql+pymysql://appuser:strongpassword@localhost/examdatabase"
    )

exam_engine = create_engine(
    EXAM_DATABASE_URL,
    pool_size=5,
    max_overflow=10,
    pool_timeout=30,
    pool_recycle=3600,
    pool_pre_ping=True,
)

ExamSessionLocal = sessionmaker(bind=exam_engine)
ExamBase = declarative_base()

logger.info("[EXAM-DB] Exam database engine initialised (pool_size=5, max_overflow=10)")


def get_exam_db():
    db = ExamSessionLocal()
    try:
        yield db
    finally:
        db.close()
