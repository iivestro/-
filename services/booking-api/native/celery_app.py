import os
from celery import Celery

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "native.settings")
app = Celery("hader")
app.conf.update(
    broker_url=os.environ["CELERY_BROKER_URL"],
    task_serializer="json",
    accept_content=["json"],
    result_backend=None,
    task_ignore_result=True,
    worker_prefetch_multiplier=1,
    task_acks_late=True,
    task_reject_on_worker_lost=True,
    broker_transport_options={"visibility_timeout": 300},
    broker_connection_timeout=5,
    broker_connection_retry_on_startup=True,
    task_soft_time_limit=60,
    task_time_limit=90,
    timezone="Asia/Baghdad",
    beat_schedule={
        "appointment-reminders": {
            "task": "native.tasks.remind_appointments",
            "schedule": 60.0,
            "options": {"expires": 55},
        },
        "clear-expired-replays": {
            "task": "native.tasks.clear_expired_replays",
            "schedule": 900.0,
            "options": {"expires": 850},
        },
        "clear-expired-ambulance-requests": {
            "task": "native.tasks.clear_expired_ambulance_requests",
            "schedule": 900.0,
            "options": {"expires": 850},
        },
        "clear-expired-sessions": {
            "task": "native.tasks.clear_expired_sessions",
            "schedule": 3600.0,
            "options": {"expires": 1800},
        },
    },
    imports=("native.tasks",),
)


# HADER uses Celery only for fire-and-forget tasks. The Celery settings accessor
# honors CELERY_RESULT_BACKEND ahead of application defaults; reject overrides
# before a worker or scheduler can initialize any result backend.
if app.conf.result_backend is not None:
    raise RuntimeError("HADER Celery result backends are disabled")
