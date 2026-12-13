"""Eligibility, lifecycle and storage shared by the API and administration."""

from functools import lru_cache
from hashlib import sha256
from datetime import timedelta

from cryptography.fernet import Fernet, MultiFernet
from django.conf import settings
from django.db import connection
from django.db.models import Exists, OuterRef, Q
from django.utils import timezone

from .models import (
    Account,
    DoctorChatAudit,
    DoctorChatConsent,
    DoctorChatControl,
    DoctorChatProvider,
    DoctorThread,
)
from .provider_credentials import reviewed_accounts


@lru_cache(maxsize=4)
def cipher(keys):
    try:
        return MultiFernet([Fernet(key) for key in keys])
    except (TypeError, ValueError):
        return None


def deployment_allowed():
    return bool(
        settings.HADER_DOCTOR_CHAT_ALLOWED
        and settings.MEDICAL_CLAMAV_HOST
        and cipher(settings.HADER_DOCTOR_CHAT_KEYS)
    )


def control(*, lock=False):
    rows = DoctorChatControl.objects.select_related("patient_policy", "doctor_policy")
    if lock:
        rows = rows.select_for_update(of=("self",))
    return rows.get(pk=1)


def shared_control():
    # Starts may run concurrently. Admin changes still wait for reservations to commit.
    with connection.cursor() as cursor:
        cursor.execute("SELECT id FROM native_doctorchatcontrol WHERE id = 1 FOR SHARE")
    return control()


def pending_cutoff():
    return timezone.now() - timedelta(minutes=5)


def eligible_doctors():
    return (
        reviewed_accounts()
        .filter(
            role__in=("doctor", "center_doctor"),
            is_active=True,
            credential_verified=True,
            credential_expires__gte=timezone.localdate(),
        )
        .filter(
            Q(membership__isnull=True)
            | Q(
                membership__starts__lte=timezone.localdate(),
                membership__ends__gte=timezone.localdate(),
            )
        )
    )


def approved_doctors():
    return DoctorChatProvider.objects.filter(
        approved=True, account_id__in=eligible_doctors().values("pk")
    )


def available_doctors(policy):
    return (
        approved_doctors()
        .filter(
            available_until__gt=timezone.now(),
            account_id__in=DoctorChatConsent.objects.filter(thread=None, policy=policy).values(
                "account"
            ),
        )
        .filter(
            ~Exists(
                DoctorThread.objects.filter(doctor=OuterRef("pk"), ended_at=None).filter(
                    Q(started_at__isnull=False) | Q(requested_at__gt=pending_cutoff())
                )
            )
        )
    )


def audit(action, target, actor=None):
    DoctorChatAudit.objects.create(action=action, target=str(target), actor=actor)


def policy_digest(body):
    return sha256(body.encode("utf-8")).hexdigest()


def close_threads(threads, *, actor=None):
    now = timezone.now()
    ids = list(
        threads.filter(ended_at=None)
        .order_by("pk")
        .select_for_update()
        .values_list("pk", flat=True)
    )
    DoctorThread.objects.filter(pk__in=ids).update(ended_at=now)
    DoctorChatAudit.objects.bulk_create(
        [DoctorChatAudit(actor=actor, action="thread_closed", target=str(pk)) for pk in ids],
        batch_size=250,
    )


def active_participants(thread):
    return (
        Account.objects.filter(
            pk=thread.patient,
            role="patient",
            is_active=True,
            session_revision=thread.patient_revision,
        ).exists()
        and approved_doctors()
        .filter(pk=thread.doctor, account__session_revision=thread.doctor_revision)
        .exists()
    )


def availability_deadline():
    return timezone.now() + timedelta(minutes=5)
