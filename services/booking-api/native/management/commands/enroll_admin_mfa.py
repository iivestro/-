from getpass import getpass
from uuid import uuid4

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from native.admin_mfa import admin_cipher, parse_authenticator_key
from native.models import Account, AdminAuthenticator


class Command(BaseCommand):
    help = "Enroll or replace the TOTP authenticator for an existing administrator."

    def add_arguments(self, parser):
        parser.add_argument("username")

    def handle(self, *args, **options):
        if not settings.HADER_ADMIN_MFA_KEY:
            raise CommandError("Configure HADER_ADMIN_MFA_KEY before enrollment.")
        try:
            account = Account.objects.get(
                username=options["username"], role="admin", is_active=True
            )
        except Account.DoesNotExist as exc:
            raise CommandError("Active administrator unavailable.") from exc
        try:
            key = parse_authenticator_key(getpass("Authenticator Base32 secret: "))
        except ValueError as exc:
            raise CommandError(str(exc)) from exc
        with transaction.atomic():
            AdminAuthenticator.objects.update_or_create(
                account=account,
                defaults={
                    "encrypted_key": admin_cipher().encrypt(key),
                    "revision": uuid4(),
                    "last_step": -1,
                    "failed_attempts": 0,
                    "retry_after": None,
                },
            )
        self.stdout.write("Authenticator enrolled. Existing admin sessions require a new login.")
