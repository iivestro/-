"""Explicit, bounded removal of message contents under an approved retention policy."""

from datetime import timedelta

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.db.models import Exists, OuterRef
from django.utils import timezone

from ...doctor_chat_services import audit, control
from ...models import DoctorChatHold, DoctorChatMessage, DoctorThread


class Command(BaseCommand):
    help = "Preview or explicitly purge closed doctor chat contents under approved retention."

    def add_arguments(self, parser):
        parser.add_argument("--apply", action="store_true")

    @transaction.atomic
    def handle(self, *args, **options):
        config = control(lock=True)
        if (
            not config.retention_days
            or not config.retention_reference
            or config.retention_reference != settings.HADER_DOCTOR_CHAT_RETENTION_APPROVAL
        ):
            raise CommandError("No matching approved doctor chat retention policy.")
        now = timezone.now()
        cutoff = now - timedelta(days=config.retention_days)
        holds = DoctorChatHold.objects.filter(thread_id=OuterRef("pk"), released_at=None)
        candidates = DoctorThread.objects.filter(ended_at__lte=cutoff, purged_at=None).filter(
            ~Exists(holds)
        )
        candidates = candidates.order_by("ended_at", "pk").select_for_update()
        ids = list(candidates.values_list("pk", flat=True)[:50])
        if not options["apply"]:
            self.stdout.write(f"Eligible in this batch: {len(ids)}")
            return
        DoctorChatMessage.objects.filter(thread_id__in=ids).delete()
        DoctorThread.objects.filter(pk__in=ids).update(purged_at=now)
        for pk in ids:
            audit("content_purged", pk)
        self.stdout.write(f"Contents removed from live storage: {len(ids)}")
