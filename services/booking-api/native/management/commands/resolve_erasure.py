"""Execute an operator-reviewed full release, never infer retention from account age."""
import hashlib
import json
import os
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.db.models import ProtectedError, Q
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from native.models import (
    Account, AmbulanceRequest, Appointment, Clinic, DoctorTalkRoom, ErasureReceipt, HomeDocument,
    HomeProvider, HomeRequest, QueueEntry, Record, Ticket, VerifiedErasure,
)
from native.views import storage
from native.erasure_status import notify_privacy_admins


def approval(number):
    directory = os.environ.get("HADER_ERASURE_APPROVAL_DIR")
    if not directory or not Path(directory).is_absolute():
        raise CommandError("Mount reviewed decisions read-only.")
    try:
        raw = (Path(directory) / f"{number}.json").read_bytes()
        decision = json.loads(raw)
        release = parse_datetime(decision["release_after"])
        valid = (
            decision["ticket"] == number
            and decision["release_all"] is True
            and isinstance(decision["policy"], str)
            and decision["policy"].strip()
            and release and timezone.is_aware(release) and release <= timezone.now()
            and isinstance(decision["account"], str)
        )
    except (OSError, KeyError, ValueError, TypeError) as exc:
        raise CommandError("Missing or invalid decision.") from exc
    if not valid:
        raise CommandError("Retention not released.")
    return decision["account"], hashlib.sha256(raw).hexdigest(), decision.get("release_shared_care") is True


@transaction.atomic
def remove_account(number, identity, digest, release_shared_care=False):
    receipt = ErasureReceipt.objects.filter(pk=number).first()
    if receipt:
        if receipt.decision_digest != digest:
            raise CommandError("Decision mismatch.")
        return
    request = VerifiedErasure.objects.filter(ticket_id=number).first()
    if not request or str(request.account_id) != identity or request.ticket.owner_id != request.account_id:
        raise CommandError("No matching verified request.")
    account = Account.objects.select_for_update().get(pk=request.account_id)
    if account.is_staff or account.is_superuser or account.role in ("admin", "staff"):
        raise CommandError("Privileged account.")
    keys = [f"{account.pk}/{pk}" for pk in
            Record.objects.filter(patient=account).values_list("pk", flat=True)]
    if DoctorTalkRoom.objects.filter(patient_id=account.pk).exists() or DoctorTalkRoom.objects.filter(doctor_id=account.pk).exists():
        raise CommandError("Doctor conversation evidence requires a separate retention review.")
    ambulance = AmbulanceRequest.objects.filter(Q(patient=account) | Q(hospital__account=account))
    if ambulance.exists() and (not release_shared_care or ambulance.exclude(status="completed").exists()):
        raise CommandError("Ambulance records require an independent release and completed requests.")
    if account.role == "patient":
        bookings = Appointment.objects.filter(patient=account)
        visits = HomeRequest.objects.filter(patient=account)
        if bookings.exists() or visits.exists():
            if not release_shared_care:
                raise CommandError("Shared care records require an explicit independent release.")
            if (bookings.exclude(status__in=("completed", "cancelled", "rejected")).exists()
                    or bookings.filter(Q(requested_date__gte=timezone.localdate()) | Q(appointment_at__date__gte=timezone.localdate())).exists()
                    or QueueEntry.objects.filter(appointment__in=bookings, day__gte=timezone.localdate()).exists()
                    or visits.exclude(Q(status__in=("results_ready", "cancelled", "rejected")) | Q(status="completed") & ~Q(provider__kind="lab")).exists()):
                raise CommandError("Active or recent care records remain protected.")
            documents = HomeDocument.objects.filter(request__in=visits)
            keys.extend(f"{account.pk}/{pk}" for pk in documents.values_list("pk", flat=True))
            documents.delete()
            visits.delete()
            QueueEntry.objects.filter(appointment__in=bookings).delete()
            bookings.delete()
    request.delete()
    Ticket.objects.filter(owner=account).delete()
    Clinic.objects.filter(doctor=account).delete()
    HomeProvider.objects.filter(account=account).delete()
    account.delete()
    ErasureReceipt.objects.create(
        ticket_number=number, decision_digest=digest, pending_keys=keys,
    )


def purge_object(client, key):
    params = {"Bucket": settings.S3_BUCKET, **settings.S3_OWNER_PARAMETERS}
    pages = client.get_paginator("list_object_versions").paginate(Prefix=key, **params)
    versions = [row["VersionId"] for page in pages for group in ("Versions", "DeleteMarkers")
                for row in page.get(group, []) if row["Key"] == key]
    for version in versions:
        client.delete_object(Key=key, VersionId=version, **params)
    remaining = client.list_object_versions(Prefix=key, **params)
    if any(row["Key"] == key for group in ("Versions", "DeleteMarkers")
           for row in remaining.get(group, [])):
        raise CommandError("Object still present. Retry after storage review.")


class Command(BaseCommand):
    help = "Resolve one approved ticket. Retry with the same decision after storage failures."

    def add_arguments(self, parser):
        parser.add_argument("ticket", type=int)

    def handle(self, ticket, **options):
        identity, digest, release_shared_care = approval(ticket)
        try:
            remove_account(ticket, identity, digest, release_shared_care)
        except ProtectedError as exc:
            raise CommandError("Shared records protected. Review dependencies first.") from exc
        receipt = ErasureReceipt.objects.get(pk=ticket)
        if not receipt.completed_at:
            for key in receipt.pending_keys:
                purge_object(storage(), key)
            with transaction.atomic():
                receipt = ErasureReceipt.objects.select_for_update().get(pk=ticket)
                if not receipt.completed_at:
                    receipt.pending_keys = []
                    receipt.completed_at = timezone.now()
                    receipt.save(update_fields=["pending_keys", "completed_at"])
                    notify_privacy_admins(ticket, "اكتمل حذف حساب", "أزيل الحساب وملفاته من التخزين النشط؛ راجع حالة الإبلاغ والنسخ الاحتياطية.")
        self.stdout.write("Active storage cleared. Confirm backup controls and notify requester.")
