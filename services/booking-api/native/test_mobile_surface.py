from secrets import token_urlsafe
from cryptography.fernet import Fernet
from django.core import mail
from django.core.cache import cache
from django_otp.oath import totp
from django.test import Client, TestCase, override_settings

from .admin_mfa import admin_cipher
from .models import Account, AdminAuthenticator, Clinic, HomeProvider, ProviderLocation, RepresentativeProfile

_FIXTURE_CREDENTIAL_1 = "FixtureA1!" + token_urlsafe(24)
_FIXTURE_CREDENTIAL_2 = "FixtureA1!" + token_urlsafe(24)
_FIXTURE_CREDENTIAL_3 = "FixtureA1!" + token_urlsafe(24)


@override_settings(HADER_MOBILE_ADMIN_ONLY=True, HADER_NATIVE_ONBOARDING_ONLY=False)
class MobileAdminSurfaceTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.admin = Account.objects.create_user("admin@surface.invalid", role="admin",
                                                full_name="Admin", password=_FIXTURE_CREDENTIAL_1)
        cls.patient = Account.objects.create_user("patient@surface.invalid", role="patient",
                                                  full_name="Patient", password=_FIXTURE_CREDENTIAL_1)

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
                    "password": _FIXTURE_CREDENTIAL_1, "csrfmiddlewaretoken": csrf},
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

    def test_admin_home_organized_dashboard_and_existing_links(self):
        self.client.force_login(self.admin)
        response = self.client.get("/admin.html", secure=True)
        self.assertTemplateUsed(response, "admin_dashboard.html")
        self.assertContains(response, 'aria-label="أقسام البوابة"')
        self.assertContains(response, 'data-hader-dashboard="true"')
        self.assertContains(response, "/portal-assets/admin-dashboard.css?v=aura-245")
        self.assertContains(response, 'data-section="hospital"')
        self.assertContains(response, "المراكز الطبية النشطة")
        links = {link["key"]: link for _, group in response.context["groups"] for link in group}
        self.assertNotEqual(links["doctors"]["icon"], links["hospital"]["icon"])
        self.assertEqual(dict(response.context["metrics"])["إجمالي المراجعين المسجلين"], 1)
        for path in ("/portal/admin/accounts?role=patient", "/portal/admin/accounts?role=doctor",
                     "/portal/admin/accounts?role=medical_center", "/portal/admin/accounts?role=center_doctor",
                     "/portal/admin/managers", "/portal/admin/complaints", "/portal/admin/hospitals",
                     "/home-admin.html?kind=laboratory", "/home-admin.html?kind=nursing"):
            self.assertContains(response, f'href="{path}"')
        for path in ("/portal/admin/metrics", "/portal/admin/accounts", "/portal/admin/bookings",
                     "/admin-representatives.html", "/home-admin.html",
                     "/portal/notifications", "/portal/support", "/portal/offers"):
            self.assertContains(response, f'href="{path}"')
        self.assertNotContains(response, "/portal/emergency")
        self.assertNotContains(response, "<script")
        self.assertIn("script-src 'none'", response["Content-Security-Policy"])
        self.assertEqual(self.client.get("/portal/admin/metrics", secure=True).status_code, 200)
        self.client.force_login(self.patient)
        self.assertEqual(self.client.get("/admin.html", secure=True).status_code, 403)

    def test_home_provider_categories_are_separate_and_admin_only(self):
        for kind in ("lab", "nurse_male", "nurse_female"):
            account = Account.objects.create_user(f"{kind}@surface.invalid", role="home_service_provider",
                                                  full_name=kind, password=_FIXTURE_CREDENTIAL_1)
            HomeProvider.objects.create(account=account, kind=kind)
        self.client.force_login(self.admin)
        route = "/v2/admin/home/providers"
        for category, expected in (("laboratory", {"lab"}), ("nursing", {"nurse_male", "nurse_female"})):
            response = self.client.get(route, {"kind": category}, secure=True)
            self.assertEqual(response.status_code, 200)
            self.assertEqual({row["display_name"] for row in response.json()["results"]}, expected)
        self.client.force_login(self.patient)
        self.assertEqual(self.client.get(route, {"kind": "laboratory"}, secure=True).status_code, 403)

    def test_mobile_admin_sections_are_scoped_and_server_rendered(self):
        doctor = Account.objects.create_user("doctor-sections@surface.invalid", role="doctor",
                                             full_name="Unique doctor", password=_FIXTURE_CREDENTIAL_1)
        for kind in ("lab", "nurse_male"):
            provider = Account.objects.create_user(f"{kind}@sections.invalid", role="home_service_provider",
                                                   full_name=f"Unique {kind}", password=_FIXTURE_CREDENTIAL_1)
            HomeProvider.objects.create(account=provider, kind=kind)
        self.client.force_login(self.admin)
        patients = self.client.get("/portal/admin/accounts?role=patient", secure=True)
        self.assertContains(patients, "<h1>إدارة المراجعين</h1>", html=True)
        self.assertNotContains(patients, 'id="create-account"')
        self.assertNotContains(patients, doctor.full_name)
        doctors = self.client.get("/portal/admin/accounts?role=doctor", secure=True)
        self.assertContains(doctors, "<h1>إدارة الأطباء</h1>", html=True)
        self.assertContains(doctors, doctor.full_name)
        self.assertContains(doctors, 'data-section="doctors" aria-current="page"')
        self.assertNotContains(doctors, 'name="center"')
        self.assertNotContains(doctors, "Patient")
        for category, label, present, absent in (
            ("laboratory", "إدارة المختبرات الطبية", "Unique lab", "Unique nurse_male"),
            ("nursing", "إدارة التمريض", "Unique nurse_male", "Unique lab"),
        ):
            page = self.client.get(f"/home-admin.html?kind={category}", secure=True, follow=True)
            self.assertContains(page, label)
            self.assertContains(page, present)
            self.assertNotContains(page, absent)
            self.assertNotContains(page, "<script")
            self.assertContains(page, "/portal-assets/admin-doctor-photos-1.css")
        reps = self.client.get("/admin-representatives.html", secure=True, follow=True)
        self.assertContains(reps, "إدارة المندوبين")
        self.assertNotContains(reps, "دخول المدير")
        self.assertNotContains(reps, "<script")
        self.client.force_login(self.patient)
        for path in ("/portal/home-admin?kind=laboratory", "/portal/rep-admin"):
            self.assertEqual(self.client.get(path, secure=True).status_code, 403)

    def test_complete_doctor_creation_uses_existing_admin_session(self):
        specialty = "اختصاص تجريبي"
        self.client.force_login(self.admin)
        route = "/portal/admin/create-doctor"
        response = self.client.get(route, secure=True)
        self.assertContains(response, "اسم العيادة")
        self.assertContains(response, "صورة الطبيب")
        self.assertContains(response, "data-location-map")
        self.assertIn("script-src 'self'", response["Content-Security-Policy"])
        data = {"full_name": "Complete doctor", "email": "complete-doctor@surface.invalid",
                "governorate": "Najaf", "phone": "07700000123", "password": _FIXTURE_CREDENTIAL_1,
                "confirmation": _FIXTURE_CREDENTIAL_1, "specialty_name": specialty,
                "latitude": "32", "longitude": "44", "clinic_name": "Complete clinic", "clinic_address": "Synthetic address",
                "maps_url": "https://example.invalid/maps", "daily_limit": 30,
                "csrfmiddlewaretoken": self.client.cookies["csrftoken"].value}
        response = self.client.post(route, data, secure=True, HTTP_ORIGIN="https://testserver")
        self.assertEqual(response.status_code, 302)
        clinic = Clinic.objects.get(doctor__username=data["email"])
        self.assertEqual(clinic.practice.name, data["clinic_name"])
        self.assertEqual(clinic.specialty_name, specialty)
        listing = self.client.get(response.url, secure=True)
        self.assertContains(listing, specialty)
        self.assertContains(listing, data["clinic_name"])
        self.assertContains(listing, "اشتراكات فعالة")
        self.assertTrue(ProviderLocation.objects.filter(pk=clinic.pk, latitude=32, longitude=44).exists())
        self.assertEqual(clinic.practice.phone, "")
        profile = f"/portal/admin/clinic-profile/{clinic.pk}"
        changes = {"name": "Complete clinic", "latitude": "31.99", "specialty_name": specialty,
                   "csrfmiddlewaretoken": self.client.cookies["csrftoken"].value}
        self.assertEqual(self.client.post(profile, changes, secure=True, HTTP_ORIGIN="https://testserver").status_code, 400)
        changes["longitude"] = "44.33"
        self.assertEqual(self.client.post(profile, changes, secure=True, HTTP_ORIGIN="https://testserver").status_code, 302)
        clinic.refresh_from_db()
        self.assertEqual(clinic.practice.longitude, 44.33)
        self.assertTrue(ProviderLocation.objects.filter(pk=clinic.pk, latitude=31.99, longitude=44.33).exists())
        self.client.force_login(self.patient)
        self.assertEqual(self.client.get(route, secure=True).status_code, 403)

    def test_center_map_persists_only_complete_points(self):
        center = Account.objects.create_user("map-center@surface.invalid", role="medical_center",
                                             full_name="Map center", password=_FIXTURE_CREDENTIAL_1)
        self.client.force_login(self.admin)
        route = f"/portal/admin/center-profile/{center.pk}"
        page = self.client.get(route, secure=True)
        self.assertContains(page, "data-location-map")
        data = {"name": "Map center", "latitude": "32", "longitude": "44",
                "csrfmiddlewaretoken": self.client.cookies["csrftoken"].value}
        response = self.client.post(route, data, secure=True, HTTP_ORIGIN="https://testserver")
        self.assertEqual(response.status_code, 302)
        self.assertTrue(ProviderLocation.objects.filter(pk=center.pk, latitude=32, longitude=44).exists())
        data["longitude"] = ""
        self.assertEqual(self.client.post(route, data, secure=True, HTTP_ORIGIN="https://testserver").status_code, 400)

    def test_onboarding_and_health_remain_available(self):
        for path in ("/portal/register/representative", "/health", "/v2/session"):
            self.assertEqual(self.client.get(path, secure=True).status_code, 200, path)
        for path in ("/portal/activate", "/portal/representative-verify", "/portal/emergency",
                     "/portal/emergency/1", "/v2/emergency/chats", "/v2/emergency/chats/1/messages",
                     "/v2/emergency/chats/1/images", "/v2/emergency/guest", "/functions/v1/emergency-chat",
                     "/v2/activate", "/v2/representatives/verify", "/v2/admin/invitations"):
            self.assertEqual(self.client.get(path, secure=True).status_code, 404, path)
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
    password = _FIXTURE_CREDENTIAL_2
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
        self.assertNotContains(self.admin_browser.get("/", secure=True), "إدارة صور الأطباء")
        self.assertEqual(self.admin_browser.get("/portal/admin/accounts", secure=True).status_code, 200)

    def test_admin_creates_professional_with_password_and_no_invitation(self):
        self.login_admin()
        data = {"email": "doctor@mobile-release.invalid", "role": "doctor",
                "full_name": "Synthetic Doctor", "governorate": "Najaf", "password": self.password}
        self.assertEqual(self.api(self.mobile, "/v2/admin/accounts", data).status_code, 403)
        with self.captureOnCommitCallbacks(execute=True):
            created = self.api(self.admin_browser, "/v2/admin/accounts", data)
        self.assertEqual(created.status_code, 201)
        self.assertEqual(len(mail.outbox), 0)
        account = Account.objects.get(username=data["email"])
        self.assertTrue(account.is_active)
        self.assertTrue(account.check_password(self.password))
        self.assertNotIn("password", created.json())
        self.assertEqual(self.api(self.admin_browser, "/v2/admin/accounts", data).status_code, 409)
        self.assertEqual(self.api(self.admin_browser, "/v2/admin/accounts",
                                  {**data, "email": "emergency@mobile-release.invalid",
                                   "role": "emergency_doctor"}).status_code, 400)
        response = self.api(self.mobile, "/v2/session", {"identifier": account.username, "password": self.password})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["role"], "doctor")
        self.assertEqual(self.mobile.get("/portal/admin/accounts", secure=True).status_code, 403)
        self.assertEqual(self.mobile.get("/v2/clinics/managed", secure=True).status_code, 200)

    def test_old_emergency_login_and_endpoints_are_retired(self):
        account = Account.objects.create_user("retired@mobile-release.invalid", role="emergency_doctor",
                                              password=self.password)
        self.assertEqual(self.api(self.mobile, "/v2/session",
                         {"identifier": account.username, "password": self.password}).status_code, 403)
        for path in ("/v2/emergency/chats", "/v2/emergency/guest",
                     "/functions/v1/emergency-chat", "/v2/activate", "/v2/representatives/verify"):
            self.assertEqual(self.api(self.mobile, path, {}).status_code, 404)
        self.mobile.force_login(account)
        self.assertIsNone(self.mobile.get("/v2/session", secure=True).json()["account"])

    def test_representative_registration_and_admin_approval_without_email(self):
        self.login_admin()
        email = "rep@mobile-release.invalid"
        with self.captureOnCommitCallbacks(execute=True):
            response = self.api(self.mobile, "/v2/representatives/register",
                                {"email": email, "password": self.password, "full_name": "Synthetic Rep Name",
                                 "phone": "07700000142", "governorate": "Najaf",
                                 "employer_type": "company", "employer_name": "Synthetic employer"})
        self.assertEqual(response.status_code, 202)
        account = Account.objects.get(username=email)
        self.assertEqual(len(mail.outbox), 0)
        self.assertFalse(account.is_active)
        self.assertEqual(RepresentativeProfile.objects.get(account=account).status, "pending")
        status = f"/v2/admin/representatives/{account.pk}/status"
        directory = self.admin_browser.get("/v2/admin/representatives", secure=True).json()["results"]
        self.assertEqual(directory[0]["status"], "pending")
        self.assertEqual(self.api(self.mobile, status, {"status": "approved"}, "put").status_code, 403)
        credentials = {"identifier": email, "password": self.password}
        self.assertEqual(self.api(self.mobile, "/v2/session", credentials).status_code, 403)
        self.assertEqual(self.api(self.admin_browser, status, {"status": "approved"}, "put").status_code, 204)
        login = self.api(self.mobile, "/v2/session", credentials)
        self.assertEqual(login.status_code, 200)
        self.assertEqual(login.json()["role"], "representative")
        self.assertEqual(self.mobile.get("/v2/representatives/slots", secure=True).status_code, 200)
        self.assertEqual(self.mobile.get("/portal/admin/accounts", secure=True).status_code, 403)

    def test_old_pending_email_request_can_be_reviewed_without_mail(self):
        self.login_admin()
        account = Account.objects.create_user("old-rep@mobile-release.invalid", role="representative",
                                              is_active=False, password=self.password)
        RepresentativeProfile.objects.create(account=account, status="pending_email",
                                             employer_type="company", employer_name="Synthetic employer")
        directory = self.admin_browser.get("/v2/admin/representatives", secure=True).json()["results"]
        self.assertEqual(directory[0]["status"], "pending")
        path = f"/v2/admin/representatives/{account.pk}/status"
        self.assertEqual(self.api(self.admin_browser, path, {"status": "approved"}, "put").status_code, 204)
        account.refresh_from_db()
        self.assertTrue(account.is_active)
        self.assertEqual(RepresentativeProfile.objects.get(account=account).status, "approved")


@override_settings(HADER_MOBILE_ADMIN_ONLY=False,
                   HADER_ADMIN_MFA_REQUIRED=False)
class RetiredEmergencyWebTests(TestCase):
    def test_legacy_web_profile_cannot_reopen_emergency_service(self):
        account = Account.objects.create_user("retired-web@hader.invalid", role="emergency_doctor",
                                               password=_FIXTURE_CREDENTIAL_3)
        client = Client(enforce_csrf_checks=True)
        session = client.get("/v2/session", secure=True).json()
        response = client.post("/v2/session", {"identifier": account.username,
                               "password": _FIXTURE_CREDENTIAL_3},
                               content_type="application/json", secure=True,
                               HTTP_ORIGIN="https://testserver", HTTP_X_CSRFTOKEN=session["csrfToken"])
        self.assertEqual(response.status_code, 403)
        for path in ("/functions/v1/emergency-chat", "/v2/emergency/chats", "/v2/emergency/guest",
                     "/v2/emergency/chats/1/messages", "/portal/emergency", "/portal/emergency/1"):
            self.assertEqual(client.get(path, secure=True).status_code, 404, path)
        client.force_login(account)
        self.assertIsNone(client.get("/v2/session", secure=True).json()["account"])
