from datetime import timedelta
from secrets import token_urlsafe
from uuid import uuid4

from cryptography.fernet import Fernet
from django.conf import settings
from django.contrib.sessions.models import Session
from django.core.cache import cache
from django.test import Client, TestCase, override_settings
from django.utils import timezone
from django_otp.oath import totp

from .admin_mfa import admin_cipher
from .models import Account, AdminAuthenticator

_FIXTURE_CREDENTIAL_1 = "FixtureA1!" + token_urlsafe(24)


@override_settings(HADER_ADMIN_MFA_REQUIRED=True, HADER_ADMIN_MFA_KEY=Fernet.generate_key().decode())
class AdminMFATests(TestCase):
    password = _FIXTURE_CREDENTIAL_1
    key = b"synthetic-mfa-test-1"

    @classmethod
    def setUpTestData(cls):
        cls.admin = Account.objects.create_user("mfa@hader.invalid", role="admin", password=cls.password)
        cls.patient = Account.objects.create_user("patient@hader.invalid", role="patient", password=cls.password)
        cls.device = AdminAuthenticator.objects.create(account=cls.admin, encrypted_key=admin_cipher().encrypt(cls.key))

    def setUp(self):
        cache.clear()

    def login_api(self, account, **extra):
        return self.client.post("/v2/session", {"identifier":account.username, "password":self.password, **extra},
                                content_type="application/json")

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
        form = {"identifier":self.admin.username, "password":self.password}
        self.assertContains(self.client.get("/admin.html"), 'name="otp"')
        self.assertEqual(self.client.post("/admin.html", form).status_code, 403)
        self.assertEqual(self.client.post("/admin.html", {**form, "otp":f"{totp(self.key):06d}"}).status_code, 302)
        self.assertNotContains(self.client.get("/admin.html"), "إدارة صور الأطباء")
        AdminAuthenticator.objects.filter(pk=self.admin.pk).update(revision=uuid4())
        self.assertContains(self.client.get("/admin.html"), "تسجيل الدخول")
        self.assertEqual(self.client.get("/v2/admin/home/providers").status_code, 403)

    def test_existing_password_only_session_and_portrait_form_are_bound_by_same_policy(self):
        self.client.force_login(self.admin)
        self.assertEqual(self.client.get("/v2/admin/home/providers").status_code, 403)
        self.assertEqual(self.client.get("/admin-doctor-photos.html").status_code, 302)
        form = {"identifier": self.admin.username, "password": self.password}
        self.assertContains(self.client.get("/admin.html"), 'name="otp"')
        self.assertEqual(self.client.post("/admin.html", form).status_code, 403)
        self.assertEqual(self.client.post("/admin.html", {**form, "otp":f"{totp(self.key):06d}"}).status_code, 302)
        self.assertEqual(self.client.get("/admin-doctor-photos.html").status_code, 302)

    def test_repeated_failed_codes_cool_down_the_account(self):
        otp = f"{totp(self.key):06d}"
        bad = f"{(int(otp) + 1) % 1_000_000:06d}"
        for _ in range(5):
            self.assertEqual(self.login_api(self.admin, otp=bad).status_code, 403)
        self.assertEqual(self.login_api(self.admin, otp=otp).status_code, 403)
        self.device.refresh_from_db()
        self.assertIsNotNone(self.device.retry_after)

    @override_settings(HADER_MOBILE_ADMIN_ONLY=True)
    def test_browser_refresh_keeps_mfa_session_and_logout_revokes_cookie(self):
        browser = Client(enforce_csrf_checks=True)
        browser.get("/admin.html", secure=True)
        form = {"identifier": self.admin.username, "password": self.password,
                "otp": f"{totp(self.key):06d}", "csrfmiddlewaretoken": browser.cookies[settings.CSRF_COOKIE_NAME].value}
        response = browser.post("/admin.html", form, secure=True, HTTP_ORIGIN="https://testserver")
        self.assertEqual(response.status_code, 302)
        cookie = response.cookies[settings.SESSION_COOKIE_NAME]
        self.assertTrue(cookie["secure"])
        self.assertTrue(cookie["httponly"])
        self.assertEqual(cookie["samesite"], "Lax")
        self.assertEqual(cookie["path"], "/")
        self.assertEqual(cookie["domain"], "")
        self.assertGreater(int(cookie["max-age"]), 0)
        self.assertLessEqual(int(cookie["max-age"]), settings.HADER_ADMIN_SESSION_AGE)
        session_key = cookie.value
        original_expiry = Session.objects.get(session_key=session_key).expire_date
        # Simulate a restarted browser using only its persistent cookie.
        reopened = Client(enforce_csrf_checks=True)
        reopened.cookies[settings.SESSION_COOKIE_NAME] = session_key
        for path in ("/", "/admin.html", "/admin.html", "/portal/admin/accounts?role=doctor"):
            page = reopened.get(path, secure=True)
            self.assertEqual(page.status_code, 200)
            self.assertNotContains(page, 'name="otp"')
            self.assertIn("no-store", page["Cache-Control"])
        self.assertEqual(reopened.get("/v2/session", secure=True).json()["role"], "admin")
        self.assertEqual(Session.objects.get(session_key=session_key).expire_date, original_expiry)
        self.assertEqual(reopened.post("/", {"operation": "logout"}, secure=True,
                                      HTTP_ORIGIN="https://testserver").status_code, 403)
        csrf = reopened.cookies[settings.CSRF_COOKIE_NAME].value
        signed_out = reopened.post("/", {"operation": "logout", "csrfmiddlewaretoken": csrf},
                                   secure=True, HTTP_ORIGIN="https://testserver")
        self.assertEqual(signed_out.status_code, 302)
        self.assertEqual(signed_out.cookies[settings.SESSION_COOKIE_NAME]["max-age"], 0)
        self.assertFalse(Session.objects.filter(session_key=session_key).exists())
        self.assertContains(reopened.get("/admin.html", secure=True), 'name="otp"')
        # Replaying the old cookie in a different tab cannot restore the account.
        stale = Client()
        stale.cookies[settings.SESSION_COOKIE_NAME] = session_key
        self.assertIsNone(stale.get("/v2/session", secure=True).json()["account"])
        self.assertContains(stale.get("/admin.html", secure=True), 'name="otp"')

    def test_expired_admin_session_requires_mfa_again(self):
        signed_in = self.login_api(self.admin, otp=f"{totp(self.key):06d}")
        self.assertEqual(signed_in.status_code, 200)
        key = self.client.cookies[settings.SESSION_COOKIE_NAME].value
        Session.objects.filter(session_key=key).update(expire_date=timezone.now() - timedelta(seconds=1))
        self.assertIsNone(self.client.get("/v2/session", secure=True).json()["account"])
        self.assertContains(self.client.get("/admin.html", secure=True), 'name="otp"')

    @override_settings(HADER_REQUIRE_PROVIDER_CREDENTIALS=False, HADER_REQUIRE_POLICIES=False)
    def test_native_patient_and_professional_cookie_survives_restart_but_not_logout(self):
        doctor = Account.objects.create_user("session-doctor@hader.invalid", role="doctor",
                                            full_name="Synthetic doctor", password=self.password)
        for actor in (self.patient, doctor):
            with self.subTest(role=actor.role):
                client = Client(enforce_csrf_checks=True)
                csrf = client.get("/v2/session", secure=True).json()["csrfToken"]
                login_response = client.post("/v2/session",
                    {"identifier": actor.username, "password": self.password},
                    content_type="application/json", secure=True,
                    HTTP_ORIGIN="https://testserver", HTTP_X_CSRFTOKEN=csrf)
                self.assertEqual(login_response.status_code, 200)
                cookie = login_response.cookies[settings.SESSION_COOKIE_NAME]
                key = cookie.value
                self.assertTrue(cookie["secure"])
                self.assertTrue(cookie["httponly"])
                self.assertGreater(int(cookie["max-age"]), settings.HADER_ADMIN_SESSION_AGE)
                reopened = Client(enforce_csrf_checks=True)
                reopened.cookies[settings.SESSION_COOKIE_NAME] = key
                restored = reopened.get("/v2/session", secure=True).json()
                self.assertEqual(restored["role"], actor.role)
                self.assertEqual(restored["account"]["id"], str(actor.pk))
                self.assertEqual(reopened.delete("/v2/session", secure=True,
                    HTTP_ORIGIN="https://testserver", HTTP_X_CSRFTOKEN=restored["csrfToken"]).status_code, 204)
                self.assertFalse(Session.objects.filter(session_key=key).exists())
                self.assertIsNone(reopened.get("/v2/session", secure=True).json()["account"])
                stale = Client()
                stale.cookies[settings.SESSION_COOKIE_NAME] = key
                self.assertIsNone(stale.get("/v2/session", secure=True).json()["account"])
