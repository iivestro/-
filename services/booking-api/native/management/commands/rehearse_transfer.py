import json
from django.core.management.base import BaseCommand, CommandError
from django.db import connection, transaction
from native.models import Account, Appointment, History
from native.transfer import import_snapshot


class Command(BaseCommand):
    help = "Rehearse a supported export into an empty disposable stage; always roll back."

    def add_arguments(self, parser):
        parser.add_argument("snapshot")

    def handle(self, snapshot, **options):
        if connection.settings_dict["NAME"] not in ("hader_stage", "test_hader_stage"):
            raise CommandError("An empty staging database is required.")
        with open(snapshot, encoding="utf8") as file:
            source = json.load(file)
        with transaction.atomic():
            import_snapshot(source)
            self.stdout.write(f"Validated {Account.objects.count()} accounts, {Appointment.objects.count()} bookings, "
                              f"{History.objects.count()} histories. Rolling back.")
            transaction.set_rollback(True)
