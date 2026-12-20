from getpass import getpass
from django.contrib.auth.hashers import make_password
from django.core.management.base import BaseCommand, CommandError
from native.models import UserManagementGate


class Command(BaseCommand):
    help = "Set or rotate the owner user-management code interactively."

    def handle(self, *args, **options):
        code = getpass("New user-management code (12+ characters): ")
        confirmation = getpass("Confirm code: ")
        if not 12 <= len(code) <= 128 or code != confirmation:
            raise CommandError("Code length or confirmation invalid.")
        UserManagementGate.objects.update_or_create(
            pk=1, defaults={"password_hash": make_password(code), "failed_attempts": 0, "blocked_until": None})
        self.stdout.write(self.style.SUCCESS("User management code configured. Previous unlocks revoked."))
