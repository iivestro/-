"""Run on the isolated management host with read-only, individually approved decisions."""
from django.core.management import call_command
from django.core.management.base import BaseCommand, CommandError
from django.db.models import Exists, OuterRef

from native.models import ErasureReceipt, PrivacyFollowup


class Command(BaseCommand):
    help = "Execute only queued decisions with an independent matching release file."

    def handle(self, **options):
        finished = ErasureReceipt.objects.filter(pk=OuterRef("pk"), completed_at__isnull=False)
        pending = PrivacyFollowup.objects.filter(queued_at__isnull=False).exclude(Exists(finished))
        held = 0
        for case in pending.order_by("pk").iterator(chunk_size=50):
            try:
                call_command("resolve_erasure", str(case.pk))
            except CommandError:
                held += 1
        if held:
            raise CommandError(f"{held} releases pending retention or storage review.")
