from secrets import token_urlsafe
from uuid import uuid4

from cryptography.fernet import Fernet
from django.core.cache import cache
from django.test import TestCase, override_settings
from django_otp.oath import totp

from .admin_mfa import admin_cipher
from .models import Account, AdminAuthenticator

_FIXTURE_CREDENTIAL_1 = "FixtureA1!" + token_urlsafe(24)


@override_settings(
    HADER_ADMIN_MFA_REQUIRED=True, HADER_ADMIN_MFA_KEY=Fernet.generate_key().decode()
)
class AdminMFATests(TestCase):
    password = _FIXTURE_CREDENTIAL_1
    key = b"synthetic-mfa-test-1"

    @classmethod
    def setUpTestData(cls):
        cls.admin = Account.objects.create_user(
            "mfa@hader.invalid", role="admin", password=cls.password
        )
        cls.patient = Account.objects.create_user(
            "patient@hader.invalid", role="patient", password=cls.password
        )
        cls.device = AdminAuthenticator.objects.create(
            account=cls.admin, encrypted_key=admin_cipher().encrypt(cls.key)
        )

    def setUp(self):
        cache.clear()

    def login_api(self, account, **extra):
        return self.client.post(
            "/v2/session",
            {"identifier": account.username, "password": self.password, **extra},
            content_type="application/json",
        )

    def test_api_requires_second_factor_and_rejects_reused_code(self):
        otp = f"{totp(self.key):06d}"
        self.assertEqual(self.login_api(self.admin).status_code, 403)
        self.assertIsNone(self.client.get("/v2/session").json()["role"])
        self.assertEqual(self.login_api(self.admin, otp=otp).json()["role"], "admin")
        self.assertEqual(self.client.get("/v2/admin/home/providers").status_code, 200)
        self.client.logout()
        self.assertEqual(self.login_api(self.admin, otp=otp).status_code, 403)
        self.assertEqual(self.login_api(self.patient).json()["role"], "patient")

    def test_html_role_gate_requires_otp_and_enrollment_change_revokes_session(self):
        form = {"identifier": self.admin.username, "password": self.password}
        self.assertContains(self.client.get("/admin.html"), 'name="otp"')
        self.assertEqual(self.client.post("/admin.html", form).status_code, 403)
        self.assertEqual(
            self.client.post("/admin.html", {**form, "otp": f"{totp(self.key):06d}"}).status_code,
            302,
        )
        self.assertContains(self.client.get("/admin.html"), "إدارة صور الأطباء")
        AdminAuthenticator.objects.filter(pk=self.admin.pk).update(revision=uuid4())
        self.assertContains(self.client.get("/admin.html"), "تسجيل الدخول")
        self.assertEqual(self.client.get("/v2/admin/home/providers").status_code, 403)

    def test_existing_password_only_session_and_portrait_form_are_bound_by_same_policy(self):
        self.client.force_login(self.admin)
        self.assertEqual(self.client.get("/v2/admin/home/providers").status_code, 403)
        form = {"action": "login", "email": self.admin.username, "password": self.password}
        self.assertContains(self.client.get("/admin-doctor-photos.html"), 'name="otp"')
        self.assertEqual(self.client.post("/admin-doctor-photos.html", form).status_code, 403)
        self.assertEqual(
            self.client.post(
                "/admin-doctor-photos.html", {**form, "otp": f"{totp(self.key):06d}"}
            ).status_code,
            302,
        )
        self.assertContains(self.client.get("/admin-doctor-photos.html"), "إدارة صور الأطباء")

    def test_repeated_failed_codes_cool_down_the_account(self):
        otp = f"{totp(self.key):06d}"
        bad = f"{(int(otp) + 1) % 1_000_000:06d}"
        for _ in range(5):
            self.assertEqual(self.login_api(self.admin, otp=bad).status_code, 403)
        self.assertEqual(self.login_api(self.admin, otp=otp).status_code, 403)
        self.device.refresh_from_db()
        self.assertIsNotNone(self.device.retry_after)
