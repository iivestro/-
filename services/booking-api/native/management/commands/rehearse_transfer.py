from contextlib import nullcontext
import json
from native.record_transfer import rehearsal_bucket
from django.core.management.base import BaseCommand, CommandError
from django.db import connection, transaction
from native.models import Account, Appointment, History
from native.transfer import import_snapshot


class Command(BaseCommand):
    help = "Rehearse a supported export into an empty disposable stage; always roll back."

    def add_arguments(self, parser):
        parser.add_argument("snapshot")
        parser.add_argument("--files", help="Root of the exported medical record objects")

    def handle(self, snapshot, **options):
        if connection.settings_dict["NAME"] not in ("hader_stage", "test_hader_stage"):
            raise CommandError("An empty staging database is required.")
        with open(snapshot, encoding="utf8") as file:
            source = json.load(file)
        with rehearsal_bucket() if source.get("patient_medical_records") or source.get("home_document_objects") else nullcontext(), transaction.atomic():
            import_snapshot(source, options.get("files"))
            connection.check_constraints()
            self.stdout.write(f"Validated {Account.objects.count()} accounts, {Appointment.objects.count()} bookings, "
                              f"{History.objects.count()} histories. Rolling back.")
            transaction.set_rollback(True)
