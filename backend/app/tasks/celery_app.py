"""
tasks/celery_app.py
--------------------
Celery application factory.

Start the worker with:
    celery -A app.tasks.celery_app.celery worker --loglevel=info -P solo

The worker is entirely optional — if not running, the FastAPI service
falls back to synchronous in-request processing automatically.
"""

import os
from celery import Celery

REDIS_URL = os.getenv("REDIS_URL", "redis://localhost:6379/0")

celery = Celery(
    "nextgenrecruit_behavioral",
    broker=REDIS_URL,
    backend=REDIS_URL,
    include=["app.tasks.behavioral_tasks"],
)

celery.conf.update(
    task_serializer="json",
    accept_content=["json"],
    result_serializer="json",
    timezone="UTC",
    enable_utc=True,
    # Routing
    task_routes={
        "app.tasks.behavioral_tasks.*": {"queue": "behavioral"},
    },
    # Retry / ack behaviour
    task_acks_late=True,
    task_reject_on_worker_lost=True,
    worker_prefetch_multiplier=4,
    # Result expiry
    result_expires=3600,
)
