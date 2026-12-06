from django.core.cache import cache
from django.test import Client, TestCase, override_settings

from .models import Account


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
