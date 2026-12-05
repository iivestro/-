import os
from celery import Celery

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "native.settings")
app = Celery("hader")
app.conf.update(
    broker_url=os.environ["CELERY_BROKER_URL"],
    task_serializer="json",
    accept_content=["json"],
    task_ignore_result=True,
    broker_connection_retry_on_startup=True,
    task_soft_time_limit=60,
    task_time_limit=90,
    timezone="Asia/Baghdad",
    beat_schedule={
        "membership-expiry-notices": {
            "task": "native.tasks.notify_expired_memberships",
            "schedule": 3600.0,
            "options": {"expires": 1800},
        },
        "appointment-reminders": {
            "task": "native.tasks.remind_appointments",
            "schedule": 60.0,
            "options": {"expires": 55},
        },
        "clear-expired-sessions": {
            "task": "native.tasks.clear_expired_sessions",
            "schedule": 3600.0,
            "options": {"expires": 1800},
        },
    },
    imports=("native.tasks",),
)
