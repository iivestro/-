from celery import shared_task
from django.core.management import call_command


@shared_task(name="native.tasks.clear_expired_sessions", ignore_result=True)
def clear_expired_sessions():
    """Remove expired sessions using Django's configured session backend."""
    call_command("clearsessions")


@shared_task(name="native.tasks.remind_appointments", ignore_result=True)
def remind_appointments():
    from datetime import timedelta
    from uuid import NAMESPACE_URL, uuid5
    from django.db import transaction
    from django.utils import timezone
    from .models import Appointment, Notice
    from .push import enqueue

    now = timezone.now()
    ids = (
        Appointment.objects.filter(
            status="confirmed",
            patient__is_active=True,
            appointment_at__gt=now,
            appointment_at__lte=now + timedelta(hours=1),
        )
        .order_by("appointment_at", "pk")
        .values_list("pk", flat=True)
    )
    for pk in ids.iterator(chunk_size=500):
        with transaction.atomic():
            booking = (
                Appointment.objects.select_for_update()
                .filter(
                    pk=pk,
                    status="confirmed",
                    patient__is_active=True,
                    appointment_at__gt=timezone.now(),
                    appointment_at__lte=now + timedelta(hours=1),
                )
                .first()
            )
            if booking is None:
                continue
            key = uuid5(
                NAMESPACE_URL,
                f"hader:appointment-reminder:{pk}:{booking.appointment_at.isoformat()}",
            )
            notice, created = Notice.objects.get_or_create(
                legacy_id=key,
                defaults={
                    "recipient_id": booking.patient_id,
                    "title": "تذكير بالموعد",
                    "body": "لديك موعد طبي خلال الساعة القادمة.",
                },
            )
            if created:
                enqueue(notice)
