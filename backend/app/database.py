"""
database.py
-----------
Primary MySQL database connection for hiringdatabase.
All connection parameters are loaded from environment variables.

Required environment variable:
  DATABASE_URL   — full MySQL connection string
                   e.g. mysql+pymysql://appuser:password@localhost/hiringdatabase
"""

import os
import logging
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker, declarative_base

logger = logging.getLogger(__name__)

DATABASE_URL: str = os.environ.get("DATABASE_URL", "")
if not DATABASE_URL:
    raise RuntimeError(
        "DATABASE_URL environment variable is not set. "
        "Example: DATABASE_URL=mysql+pymysql://appuser:strongpassword@localhost/hiringdatabase"
    )

engine = create_engine(
    DATABASE_URL,
    pool_size=10,
    max_overflow=20,
    pool_timeout=30,
    pool_recycle=3600,
    pool_pre_ping=True,
)

SessionLocal = sessionmaker(bind=engine)
Base = declarative_base()

logger.info("[DB] Primary database engine initialised (pool_size=10, max_overflow=20)")


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
