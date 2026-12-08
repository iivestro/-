from secrets import token_urlsafe
import base64
from io import StringIO
from unittest.mock import patch

from cryptography.fernet import Fernet
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase, override_settings
from django_otp.oath import totp

from .models import Account, AdminAuthenticator

_FIXTURE_CREDENTIAL_1 = "FixtureA1!" + token_urlsafe(24)


@override_settings(
    HADER_ADMIN_MFA_REQUIRED=True, HADER_ADMIN_MFA_KEY=Fernet.generate_key().decode()
)
class BootstrapAdministratorTests(TestCase):
    key = b"synthetic-stage-key!"
    email = "first-admin@fixture.invalid"
    password = _FIXTURE_CREDENTIAL_1

    def create_admin(self, code):
        output = StringIO()
        seed = base64.b32encode(self.key).decode().rstrip("=")
        with patch(
            "native.management.commands.bootstrap_admin.getpass",
            side_effect=[self.password, self.password, seed, code],
        ):
            call_command("bootstrap_admin", self.email, name="Synthetic Admin", stdout=output)
        self.assertNotIn(seed, output.getvalue())
        self.assertNotIn(self.password, output.getvalue())

    def test_creates_only_an_mfa_enabled_admin_and_refuses_a_second(self):
        self.assertFalse(Account.objects.exists())
        code = f"{totp(self.key):06d}"
        self.create_admin(code)
        admin = Account.objects.get(role="admin")
        self.assertTrue(admin.check_password(self.password))
        self.assertFalse(admin.is_superuser)
        self.assertNotEqual(
            bytes(AdminAuthenticator.objects.get(account=admin).encrypted_key), self.key
        )
        data = {"identifier": self.email, "password": self.password}
        self.assertEqual(
            self.client.post("/v2/session", data, content_type="application/json").status_code, 403
        )
        self.assertEqual(
            self.client.post(
                "/v2/session", {**data, "otp": code}, content_type="application/json"
            ).status_code,
            200,
        )
        with self.assertRaisesMessage(CommandError, "already exists"):
            call_command("bootstrap_admin", "another@fixture.invalid", name="Other")
        self.assertEqual(Account.objects.count(), 1)

    def test_invalid_otp_leaves_database_empty(self):
        with self.assertRaisesMessage(CommandError, "could not be verified"):
            self.create_admin("invalid")
        self.assertFalse(Account.objects.exists())
        self.assertFalse(AdminAuthenticator.objects.exists())
