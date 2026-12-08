"""Provision the first administrator without a default password or authentication factor."""

from getpass import GetPassWarning, getpass
import re
import warnings

from django.conf import settings
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.core.validators import validate_email
from django.db import IntegrityError, connection, transaction
from django_otp.oath import TOTP

from native.admin_mfa import admin_cipher, parse_authenticator_key
from native.models import Account, AdminAuthenticator


class Command(BaseCommand):
    help = "Provision the first HADER administrator and enroll their authenticator on a trusted console."

    def add_arguments(self, parser):
        parser.add_argument("email")
        parser.add_argument("--name", required=True)

    def handle(self, *args, **options):
        if not settings.HADER_ADMIN_MFA_REQUIRED:
            raise CommandError(
                "Enable HADER_ADMIN_MFA_REQUIRED before provisioning the administrator."
            )
        email = options["email"].strip().lower()
        name = options["name"].strip()
        account = Account(username=email, email=email, full_name=name, role="admin")
        if not name:
            raise CommandError("An administrator name is required.")
        if Account.objects.filter(role="admin").exists():
            raise CommandError("An administrator already exists.")
        try:
            validate_email(email)
            account.full_clean(exclude=["password", "age"])
        except ValidationError as exc:
            raise CommandError("; ".join(exc.messages)) from exc
        try:
            with warnings.catch_warnings():
                # Never silently fall back to echoed input on redirected or unattended runs.
                warnings.simplefilter("error", GetPassWarning)
                password = getpass("Administrator password: ")
                if password != getpass("Confirm password: "):
                    raise CommandError("Passwords do not match.")
                validate_password(password, user=account)
                key = parse_authenticator_key(getpass("Authenticator Base32 secret: "))
                code = getpass("Current authenticator code: ").strip()
        except (EOFError, GetPassWarning) as exc:
            raise CommandError("Provisioning requires a trusted interactive console.") from exc
        except ValidationError as exc:
            raise CommandError("; ".join(exc.messages)) from exc
        except ValueError as exc:
            raise CommandError(str(exc)) from exc
        if not re.fullmatch(r"[0-9]{6}", code) or not TOTP(key).verify(int(code), tolerance=1):
            raise CommandError("The authenticator code could not be verified.")

        account.set_password(password)
        try:
            with transaction.atomic():
                # A transaction-scoped lock serializes simultaneous first-admin setup on PostgreSQL.
                with connection.cursor() as cursor:
                    cursor.execute("SELECT pg_advisory_xact_lock(%s)", [71069852011341])
                if Account.objects.filter(role="admin").exists():
                    raise CommandError("An administrator already exists.")
                account.save(force_insert=True)
                AdminAuthenticator.objects.create(
                    account=account, encrypted_key=admin_cipher().encrypt(key)
                )
        except IntegrityError as exc:
            raise CommandError(
                "The administrator identity conflicts with an existing account."
            ) from exc
        self.stdout.write(self.style.SUCCESS("Administrator and authenticator provisioned."))
