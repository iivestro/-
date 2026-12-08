import base64
import io
import secrets
from unittest.mock import patch

from cryptography.fernet import Fernet
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase, override_settings

from .admin_mfa import admin_cipher
from .models import Account, AdminAuthenticator

COMMAND = "enroll_admin_mfa"
PROMPT = "native.management.commands.enroll_admin_mfa.getpass"


@override_settings(HADER_ADMIN_MFA_KEY=Fernet.generate_key().decode())
class EnrollAdminMFATests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.admin = Account.objects.create_user(
            "enrollment@hader.invalid", role="admin", password=secrets.token_urlsafe(32)
        )
        cls.patient = Account.objects.create_user(
            "patient-enrollment@hader.invalid", role="patient", password=secrets.token_urlsafe(32)
        )

    @override_settings(HADER_ADMIN_MFA_KEY="")
    def test_missing_cipher_key_denies_enrollment(self):
        with patch(PROMPT) as prompt, self.assertRaises(CommandError):
            call_command(COMMAND, self.admin.username)
        prompt.assert_not_called()

    def test_nonadmin_and_unknown_accounts_are_denied(self):
        for username in (self.patient.username, "absent@hader.invalid"):
            with patch(PROMPT) as prompt, self.assertRaises(CommandError):
                call_command(COMMAND, username)
            prompt.assert_not_called()

    def test_invalid_secret_does_not_create_authenticator(self):
        with patch(PROMPT, return_value="invalid"), self.assertRaises(CommandError):
            call_command(COMMAND, self.admin.username)
        self.assertFalse(AdminAuthenticator.objects.filter(account=self.admin).exists())

    def test_enrollment_and_replacement_encrypt_and_rotate_revision(self):
        first_revision = None
        for _ in range(2):
            secret = secrets.token_bytes(20)
            with patch(PROMPT, return_value=base64.b32encode(secret).decode()):
                call_command(COMMAND, self.admin.username, stdout=io.StringIO())
            device = AdminAuthenticator.objects.get(account=self.admin)
            self.assertEqual(admin_cipher().decrypt(bytes(device.encrypted_key)), secret)
            self.assertNotEqual(bytes(device.encrypted_key), secret)
            self.assertNotEqual(device.revision, first_revision)
            self.assertEqual(device.last_step, -1)
            self.assertEqual(device.failed_attempts, 0)
            self.assertIsNone(device.retry_after)
            first_revision = device.revision
