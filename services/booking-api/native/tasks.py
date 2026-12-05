from celery import shared_task
from django.core.management import call_command


@shared_task(name="native.tasks.clear_expired_sessions", ignore_result=True)
def clear_expired_sessions():
    """Remove expired sessions using Django's configured session backend."""
    call_command("clearsessions")
