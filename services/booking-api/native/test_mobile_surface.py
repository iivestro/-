from cryptography.fernet import Fernet
from django.core import mail
from django.core.cache import cache
from django_otp.oath import totp
from django.test import Client, TestCase, override_settings

from .admin_mfa import admin_cipher
from .models import Account, AdminAuthenticator, RepresentativeProfile


@override_settings(HADER_MOBILE_ADMIN_ONLY=True)
class MobileAdminSurfaceTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.admin = Account.objects.create_user("admin@surface.invalid", role="admin",
                                                full_name="Admin", password="Surface-Test-28!")
        cls.patient = Account.objects.create_user("patient@surface.invalid", role="patient",
                                                  full_name="Patient", password="Surface-Test-28!")

    def setUp(self):
        cache.clear()
        self.client = Client(enforce_csrf_checks=True)

    def test_root_is_admin_login_not_public_portal(self):
        for path in ("/", "/index.html", "/admin.html", "/portal/login"):
            response = self.client.get(path, secure=True)
            self.assertContains(response, "بوابة الإدارة")
            self.assertNotContains(response, "بوابة المراجعين")
            self.assertNotContains(response, "إنشاء حساب مراجع")
            self.assertIn("frame-ancestors 'none'", response["Content-Security-Policy"])
        for path in ("/patients.html", "/doctor.html", "/medical-center.html",
                     "/home-provider.html", "/home-services.html", "/emergency-chat.html",
                     "/emergency.html", "/representatives.html", "/representative.html",
                     "/visit-services.html", "/portal/register/patient", "/openapi.json"):
            self.assertEqual(self.client.get(path, secure=True).status_code, 404, path)

    def test_admin_login_and_native_patient_session_are_independent(self):
        self.client.get("/", secure=True)
        csrf = self.client.cookies["csrftoken"].value
        response = self.client.post("/", {"identifier": self.patient.username,
                    "password": "Surface-Test-28!", "csrfmiddlewaretoken": csrf},
                    secure=True, HTTP_ORIGIN="https://testserver")
        self.assertEqual(response.status_code, 403)
        self.assertIsNone(self.client.get("/v2/session", secure=True).json()["account"])
        self.client.force_login(self.patient)
        self.assertEqual(self.client.get("/", secure=True).status_code, 403)
        self.assertEqual(self.client.get("/portal/admin/accounts", secure=True).status_code, 403)
        self.assertEqual(self.client.get("/v2/session", secure=True).json()["role"], "patient")
        self.client.logout()
        self.client.force_login(self.admin)
        self.assertContains(self.client.get("/", secure=True), "تسجيل الخروج")
        self.assertNotContains(self.client.get("/", secure=True), "/visit-services.html")
        self.assertEqual(self.client.get("/portal/admin/accounts", secure=True).status_code, 200)
        self.assertEqual(self.client.get("/patients.html", secure=True).status_code, 404)

    def test_admin_home_dashboard_has_live_counts_and_existing_links(self):
        self.client.force_login(self.admin)
        response = self.client.get("/admin.html", secure=True)
        self.assertContains(response, 'data-hader-dashboard="true"')
        self.assertContains(response, "/portal-assets/admin-dashboard.css")
        self.assertContains(response, "إجمالي المراجعين المسجلين")
        self.assertEqual(dict(response.context["metrics"])["إجمالي المراجعين المسجلين"], 1)
        self.assertEqual(dict(response.context["metrics"])["إجمالي الحجوزات"], 0)
        for path in ("/portal/admin/metrics", "/portal/admin/accounts", "/portal/admin/bookings",
                     "/admin-doctor-photos.html", "/admin-representatives.html", "/home-admin.html",
                     "/portal/notifications", "/portal/support", "/portal/offers"):
            self.assertContains(response, f'href="{path}"')
        self.assertNotContains(response, "<script")
        self.assertIn("script-src 'none'", response["Content-Security-Policy"])
        stylesheet = self.client.get("/portal-assets/admin-dashboard.css", secure=True)
        self.assertEqual(stylesheet.status_code, 200)
        self.assertTrue(stylesheet["Content-Type"].startswith("text/css"))
        self.client.force_login(self.patient)
        self.assertEqual(self.client.get("/admin.html", secure=True).status_code, 403)

    def test_onboarding_and_health_remain_available(self):
        for path in ("/portal/activate", "/portal/register/representative",
                     "/portal/representative-verify", "/health", "/v2/session"):
            self.assertEqual(self.client.get(path, secure=True).status_code, 200, path)
        self.assertEqual(self.client.get("/notifications.html", secure=True).status_code, 403)

    @override_settings(HADER_NATIVE_ONBOARDING_ONLY=True)
    def test_native_only_onboarding_closes_browser_forms_not_api(self):
        for path in ("/portal/activate", "/portal/register/representative",
                     "/portal/representative-verify"):
            self.assertEqual(self.client.get(path, secure=True).status_code, 404, path)
        self.assertEqual(self.client.get("/v2/session", secure=True).status_code, 200)
        self.assertContains(self.client.get("/", secure=True), "بوابة الإدارة")



@override_settings(HADER_MOBILE_ADMIN_ONLY=True, HADER_NATIVE_ONBOARDING_ONLY=True,
                   HADER_ADMIN_MFA_REQUIRED=True, HADER_ADMIN_MFA_KEY=Fernet.generate_key().decode(),
                   EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
class MobileOnlyReleaseTests(TestCase):
    password = "Synthetic-Mobile-Release-472!"
    key = b"synthetic-release-mfa"

    @classmethod
    def setUpTestData(cls):
        cls.admin = Account.objects.create_user("admin@mobile-release.invalid", role="admin",
                                                full_name="Synthetic Admin", password=cls.password)
        AdminAuthenticator.objects.create(account=cls.admin, encrypted_key=admin_cipher().encrypt(cls.key))

    def setUp(self):
        cache.clear()
        self.admin_browser = Client(enforce_csrf_checks=True)
        self.mobile = Client(enforce_csrf_checks=True)

    def api(self, client, path, body, method="post"):
        csrf = client.get("/v2/session", secure=True).json()["csrfToken"]
        return getattr(client, method)(path, body, content_type="application/json", secure=True,
                                        HTTP_ORIGIN="https://testserver", HTTP_X_CSRFTOKEN=csrf)

    def login_admin(self):
        page = self.admin_browser.get("/", secure=True)
        self.assertContains(page, 'name="otp"')
        self.assertNotContains(page, "بوابة المراجعين")
        form = {"identifier": self.admin.username, "password": self.password,
                "csrfmiddlewaretoken": self.admin_browser.cookies["csrftoken"].value}
        def submit(fields):
            return self.admin_browser.post("/", fields, secure=True, HTTP_ORIGIN="https://testserver")
        self.assertEqual(submit(form).status_code, 403)
        self.assertEqual(submit({**form, "otp": f"{totp(self.key):06d}"}).status_code, 302)
        self.assertContains(self.admin_browser.get("/", secure=True), "إدارة صور الأطباء")
        self.assertEqual(self.admin_browser.get("/portal/admin/accounts", secure=True).status_code, 200)

    def test_invitation_is_redeemable_only_in_native_api_when_web_forms_closed(self):
        self.login_admin()
        with self.captureOnCommitCallbacks(execute=True):
            invited = self.api(self.admin_browser, "/v2/admin/invitations",
                               {"email": "doctor@mobile-release.invalid", "role": "doctor",
                                "full_name": "Synthetic Doctor", "governorate": "Najaf"})
        self.assertEqual(invited.status_code, 201)
        account = Account.objects.get(username="doctor@mobile-release.invalid")
        self.assertFalse(account.is_active)
        message = mail.outbox[-1]
        self.assertIn("حاضر برو", message.body)
        self.assertNotIn("/portal/activate", message.body)
        token = message.body.strip().split()[-1]
        data = {"account_id": str(account.pk), "token": token, "password": self.password}
        self.assertEqual(self.mobile.get("/portal/activate", secure=True).status_code, 404)
        self.assertEqual(self.mobile.post("/v2/activate", data, content_type="application/json",
                                          secure=True).status_code, 403)
        self.assertEqual(self.api(self.mobile, "/v2/activate", data).status_code, 204)
        self.assertEqual(self.api(self.mobile, "/v2/activate", data).status_code, 400)
        account.refresh_from_db()
        self.assertTrue(account.is_active)
        response = self.api(self.mobile, "/v2/session", {"identifier": account.username, "password": self.password})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["role"], "doctor")
        self.assertEqual(self.mobile.get("/portal/admin/accounts", secure=True).status_code, 403)
        self.assertEqual(self.mobile.get("/doctor.html", secure=True).status_code, 404)
        self.assertEqual(self.mobile.get("/v2/clinics/managed", secure=True).status_code, 200)

    def test_representative_native_registration_verification_and_admin_approval(self):
        self.login_admin()
        email = "rep@mobile-release.invalid"
        with self.captureOnCommitCallbacks(execute=True):
            response = self.api(self.mobile, "/v2/representatives/register",
                                {"email": email, "password": self.password, "full_name": "Synthetic Rep Name",
                                 "phone": "07700000142", "governorate": "Najaf",
                                 "employer_type": "company", "employer_name": "Synthetic employer"})
        self.assertEqual(response.status_code, 202)
        account = Account.objects.get(username=email)
        message = mail.outbox[-1]
        self.assertIn("حاضر برو", message.body)
        self.assertNotIn("/representatives.html", message.body)
        self.assertNotIn("/portal/representative-verify", message.body)
        token = next(line.split(": ", 1)[1] for line in message.body.splitlines()
                     if line.startswith("رمز التحقق: "))
        status = f"/v2/admin/representatives/{account.pk}/status"
        self.assertEqual(self.api(self.admin_browser, status, {"status": "approved"}, "put").status_code, 409)
        self.assertEqual(self.mobile.get("/portal/representative-verify", secure=True).status_code, 404)
        self.assertEqual(self.api(self.mobile, "/v2/representatives/verify",
                                  {"account_id": str(account.pk), "token": token,
                                   "email": email, "password": self.password}).status_code, 204)
        self.assertEqual(RepresentativeProfile.objects.get(account=account).status, "pending")
        credentials = {"identifier": email, "password": self.password}
        self.assertEqual(self.api(self.mobile, "/v2/session", credentials).status_code, 403)
        self.assertEqual(self.api(self.admin_browser, status, {"status": "approved"}, "put").status_code, 204)
        login = self.api(self.mobile, "/v2/session", credentials)
        self.assertEqual(login.status_code, 200)
        self.assertEqual(login.json()["role"], "representative")
        self.assertEqual(self.mobile.get("/v2/representatives/slots", secure=True).status_code, 200)
        self.assertEqual(self.mobile.get("/portal/admin/accounts", secure=True).status_code, 403)
