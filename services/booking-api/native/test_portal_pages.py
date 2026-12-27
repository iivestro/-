from secrets import token_urlsafe
from datetime import datetime, time, timedelta

from django.core.cache import cache
from django.test import Client, TestCase, override_settings

from booking.contracts import BAGHDAD
from .models import Account, Appointment, CenterProfile, Clinic, Contact, HomeProvider, HomeRequest, Notice, NoticeRead, RepSlot, RepVisit, Shift
from .portal_features import FEATURES

_FIXTURE_CREDENTIAL_1 = "FixtureA1!" + token_urlsafe(24)


class HTMLPortalTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.accounts = {role: Account.objects.create_user(role + "@hader.invalid", role=role, full_name=role,
                        password=_FIXTURE_CREDENTIAL_1) for role in ("patient", "doctor", "center_doctor",
                        "medical_center", "representative", "home_service_provider", "admin")}
        cls.day = datetime.now(BAGHDAD).date()
        cls.clinic = Clinic.objects.create(doctor=cls.accounts["doctor"], daily_limit=5)
        Shift.objects.create(clinic=cls.clinic, weekday=cls.day.isoweekday() % 7, starts=time(0),
                             ends=time(23, 59), is_available=True)
        cls.provider = HomeProvider.objects.create(
            account=cls.accounts["home_service_provider"],
            kind="lab", services=["CBC", "Glucose"])

    def setUp(self):
        cache.clear()
        self.client = Client(enforce_csrf_checks=True)

    def as_role(self, role):
        self.client.force_login(self.accounts[role])

    def post_form(self, path, operation, expected=302, **fields):
        self.client.get(path, secure=True)
        csrf = self.client.cookies["csrftoken"].value
        response = self.client.post(path, {"operation":operation, "csrfmiddlewaretoken":csrf, **fields},
                                    secure=True, HTTP_ORIGIN="https://testserver")
        self.assertEqual(response.status_code, expected, response.content[:300])
        return response

    def test_each_role_renders_its_sections_without_script(self):
        for role in self.accounts:
            with self.subTest(role=role):
                self.as_role(role)
                self.assertContains(self.client.get("/"), "تسجيل الخروج")
                for key, feature in FEATURES.items():
                    response = self.client.get(f"/portal/{key}", secure=True)
                    if role in feature.roles:
                        self.assertNotContains(response, "<script")
                        self.assertIn("script-src 'none'", response["Content-Security-Policy"])
                    else:
                        self.assertEqual(response.status_code, 403)

    def test_four_original_entry_paths_share_database_session_without_legacy_fallback(self):
        aliases = {"patient": "/patients.html", "doctor": "/doctor.html",
                   "center_doctor": "/doctor.html", "medical_center": "/medical-center.html",
                   "admin": "/admin.html"}
        for role, path in aliases.items():
            with self.subTest(role=role):
                self.client.logout()
                # Login through the actual public alias, not a staging-only path.
                self.assertContains(self.client.get(path, secure=True), 'data-hader-engine="django"')
                response = self.client.post(path, {"identifier": self.accounts[role].username,
                    "password": _FIXTURE_CREDENTIAL_1,
                    "csrfmiddlewaretoken": self.client.cookies["csrftoken"].value},
                    secure=True, HTTP_ORIGIN="https://testserver")
                self.assertRedirects(response, "/", fetch_redirect_response=False)
                identity = self.client.get("/v2/session", secure=True).json()
                self.assertEqual(identity["role"], role)
                self.assertEqual(identity["account"]["id"], str(self.accounts[role].pk))
                for entry in ("/", "/index.html", path):
                    page = self.client.get(entry, secure=True)
                    self.assertContains(page, "تسجيل الخروج")
                    self.assertNotContains(page, "<script")
                    self.assertNotContains(page, "supabase")
                unrelated = "/admin.html" if role != "admin" else "/patients.html"
                self.assertEqual(self.client.get(unrelated, secure=True).status_code, 403)
                self.post_form(path, "logout")
                self.assertIsNone(self.client.get("/v2/session", secure=True).json()["account"])
                self.assertContains(self.client.get("/", secure=True), 'class="portal-grid"')

    def test_form_login_booking_and_cancel(self):
        self.client.get("/patients.html", secure=True)
        csrf = self.client.cookies["csrftoken"].value
        logged_in = self.client.post("/patients.html", {"identifier":self.accounts["patient"].username,
            "password":_FIXTURE_CREDENTIAL_1, "csrfmiddlewaretoken":csrf},
            secure=True, HTTP_ORIGIN="https://testserver")
        self.assertEqual(logged_in.status_code, 302)
        booked = self.post_form("/portal/doctors?next=https%3A%2F%2Fexample.invalid", 0,
                                doctor_id=self.clinic.pk, requested_date=self.day.isoformat())
        self.assertEqual(booked["Location"], "/portal/doctors")
        booking = Appointment.objects.get(patient=self.accounts["patient"])
        self.as_role("doctor")
        self.assertContains(self.client.get("/portal/bookings"), self.accounts["patient"].full_name)
        self.post_form("/portal/bookings", 0, expected=403, appointment_id=booking.pk, kind="doctor")
        self.as_role("patient")
        self.post_form("/portal/bookings", 0, appointment_id=booking.pk, kind="doctor")
        booking.refresh_from_db()
        self.assertEqual(booking.status, "cancelled")
        self.assertEqual(self.client.post("/portal/support", {"operation":0}, secure=True).status_code, 403)

    def test_confirmed_booking_shows_schedule_position_before_check_in(self):
        center = self.accounts["medical_center"]
        center_clinic = Clinic.objects.create(doctor=self.accounts["center_doctor"], center=center,
                                              daily_limit=10)
        patient = self.accounts["patient"]
        arrival = datetime.combine(self.day, time(0, 20), BAGHDAD)
        other = Account.objects.create_user("booking-queue-peer", full_name="Private queue peer")
        for index, clinic in enumerate((self.clinic, center_clinic)):
            tie = arrival - timedelta(minutes=5)
            for offset, state in ((-25, "confirmed"), (-10, "cancelled"), (-5, "confirmed"), (0, "confirmed")):
                peer = Account.objects.create_user(f"booking-peer-{index}-{offset}")
                time_at = arrival + timedelta(minutes=offset)
                Appointment.objects.create(clinic=clinic, patient=peer, appointment_at=time_at,
                                           requested_date=time_at.date(), created_at=tie, status=state)
            Appointment.objects.create(clinic=clinic, patient=patient, appointment_at=arrival,
                                       requested_date=self.day, created_at=arrival, status="confirmed")
            Appointment.objects.create(clinic=clinic, patient=other, appointment_at=arrival,
                                       requested_date=self.day, created_at=arrival + timedelta(seconds=2),
                                       status="confirmed")

        self.as_role("patient")
        rows = self.client.get("/v2/bookings").json()["results"]
        self.assertEqual({row["kind"]: row["patients_ahead"] for row in rows}, {"doctor": 2, "center": 2})
        self.assertEqual(self.client.get("/v2/queue").json()["results"], [])
        self.assertContains(self.client.get("/portal/bookings"), "المواعيد المؤكدة قبلك", count=2)
        self.assertNotContains(self.client.get("/portal/bookings"), "Private queue peer")
        self.as_role("doctor")
        self.assertNotIn("patients_ahead", self.client.get("/v2/bookings").json()["results"][0])

    def test_center_booking_can_be_confirmed_and_rescheduled_from_portal(self):
        center = self.accounts["medical_center"]
        clinician = self.accounts["center_doctor"]
        CenterProfile.objects.create(account=center, name="Synthetic Medical Center")
        clinic = Clinic.objects.create(doctor=clinician, center=center, daily_limit=3)
        day = self.day + timedelta(days=1)
        weekday = day.isoweekday() % 7
        Shift.objects.create(clinic=clinic, weekday=weekday, starts=time(10), ends=time(16))
        Shift.objects.create(clinic=clinic, weekday=weekday, starts=time(8), ends=time(9), daily_limit=1)

        self.as_role("patient")
        self.assertContains(self.client.get("/portal/centers"), f"/portal/doctors?center={center.pk}")
        self.assertContains(self.client.get(f"/portal/doctors?center={center.pk}"), clinician.full_name)
        self.post_form("/portal/doctors", 0, doctor_id=clinic.pk, center_id=center.pk, requested_date=day.isoformat())
        booking = Appointment.objects.get(patient=self.accounts["patient"])
        fields = {"appointment_id": booking.pk, "kind": "center"}

        self.as_role("doctor")
        self.assertNotContains(self.client.get("/portal/bookings"), "تأكيد الحجز")
        self.post_form("/portal/bookings", 1, expected=404, appointment_at=f"{day}T11:00", **fields)
        self.as_role("medical_center")
        self.assertContains(self.client.get("/medical-center.html"), 'href="/portal/bookings"')
        self.assertNotContains(self.client.get("/portal/bookings"), "تأكيد الحجز")
        self.post_form("/portal/bookings", 1, expected=403, appointment_at=f"{day}T11:00", **fields)
        self.as_role("center_doctor")
        self.post_form("/portal/bookings", 1, appointment_at=f"{day}T11:00", **fields)
        self.assertContains(self.client.get("/portal/bookings"), "تعديل الموعد")
        self.post_form("/portal/bookings", 2, expected=409, appointment_at=f"{day}T16:00", **fields)
        other = Account.objects.create_user("fixture-other-center-patient")
        blocker = Appointment.objects.create(patient=other, clinic=clinic, requested_date=day, status="pending")
        self.post_form("/portal/bookings", 2, expected=409, appointment_at=f"{day}T12:00", **fields)
        blocker.delete()
        self.post_form("/portal/bookings", 2, appointment_at=f"{day}T12:00", **fields)
        self.as_role("patient")
        self.assertContains(self.client.get("/portal/bookings"), "confirmed")
        booking.refresh_from_db()
        self.assertEqual(booking.status, "confirmed")
        self.assertEqual(booking.appointment_at.astimezone(BAGHDAD).time(), time(12))

    def test_representative_home_and_notice_scope(self):
        slot = RepSlot.objects.create(doctor=self.accounts["doctor"], day=self.day, starts=time(8),
                                      ends=time(17), capacity=2)
        self.as_role("representative")
        self.post_form("/portal/rep-slots", 1, slot=slot.pk)
        visit = RepVisit.objects.get()
        self.as_role("doctor")
        self.post_form("/portal/rep-visits", 0, record=visit.pk, entry_time="09:00")
        visit.refresh_from_db()
        self.assertEqual(visit.status, "approved")
        self.as_role("patient")
        response = self.client.get("/portal/providers", secure=True)
        self.assertContains(response, 'name="selected_services"')
        self.assertContains(response, "CBC")
        self.assertContains(response, "Glucose")
        fields = {
            "provider": self.provider.pk,
            "description": "Synthetic test",
            "address": "Test",
            "contact_phone": "07700000001",
        }
        self.post_form("/portal/providers", 0, expected=400, **fields)
        self.post_form("/portal/providers", 0, expected=400,
                       selected_services=["unknown"], **fields)
        self.assertFalse(HomeRequest.objects.exists())
        self.post_form("/portal/providers", 0,
                       selected_services=["CBC", "Glucose"], **fields)
        home = HomeRequest.objects.get()
        self.assertEqual(home.selected_services, ["CBC", "Glucose"])
        self.assertEqual(home.contact_phone, "07700000001")
        self.assertEqual(home.address, "Test")
        self.assertIsNone(home.latitude)
        self.assertIsNone(home.longitude)
        self.as_role("home_service_provider")
        arrival = (datetime.now(BAGHDAD) + timedelta(days=2)).strftime("%Y-%m-%dT%H:%M")
        self.post_form("/portal/home-requests", 2, record=home.pk, arrival=arrival)
        home.refresh_from_db()
        self.assertEqual(home.status, "accepted")
        self.assertIsNone(home.quoted_price)
        notice = Notice.objects.create(recipient=self.accounts["doctor"], body="Private test notice")
        self.as_role("patient")
        self.post_form("/portal/notifications", 0, expected=404, record=notice.pk)
        self.assertFalse(NoticeRead.objects.filter(notice=notice).exists())
        self.as_role("doctor")
        self.post_form("/portal/notifications", 0, record=notice.pk)
        self.assertTrue(NoticeRead.objects.filter(notice=notice, account=self.accounts["doctor"]).exists())

    def test_retired_emergency_pages_are_unavailable(self):
        self.as_role("patient")
        for path in ("/portal/emergency", "/portal/emergency/1"):
            self.assertEqual(self.client.get(path, secure=True).status_code, 404)
        from django.db import connection
        self.assertNotIn("native_emergencychat", connection.introspection.table_names())

    def test_clinician_private_phone_is_read_from_own_database_account(self):
        doctor = self.accounts["doctor"]
        center_doctor = self.accounts["center_doctor"]
        Contact.objects.create(account=doctor, phone="07700000181")
        Contact.objects.create(account=center_doctor, phone="07700000182")
        path = "/portal/private-phone"
        for role, own, other in (("doctor", "07700000181", "07700000182"),
                                 ("center_doctor", "07700000182", "07700000181")):
            with self.subTest(role=role):
                self.client.logout()
                self.client.get("/doctor.html", secure=True)
                response = self.client.post("/doctor.html", {
                    "identifier": self.accounts[role].username,
                    "password": _FIXTURE_CREDENTIAL_1,
                    "csrfmiddlewaretoken": self.client.cookies["csrftoken"].value,
                }, secure=True, HTTP_ORIGIN="https://testserver")
                self.assertEqual(response.status_code, 302)
                self.assertContains(self.client.get("/doctor.html", secure=True), path)
                response = self.client.get(path, secure=True)
                self.assertContains(response, own)
                self.assertNotContains(response, other)
                self.assertIn("no-store", response["Cache-Control"])
                self.assertEqual(self.client.get("/v2/profile/phone", secure=True).json(), {"phone": own})
                self.assertEqual(self.client.get(f"/v2/admin/profiles/{doctor.pk}/phone", secure=True).status_code, 403)
        self.as_role("patient")
        self.assertEqual(self.client.get(path, secure=True).status_code, 403)
        self.client.logout()
        self.assertNotContains(self.client.get(path, secure=True), "07700000181")
        self.assertEqual(self.client.get("/v2/profile/phone", secure=True).status_code, 403)


@override_settings(HADER_MOBILE_ADMIN_ONLY=True, HADER_REQUIRE_PROVIDER_CREDENTIALS=True,
                   HADER_ADMIN_MFA_REQUIRED=False)
class OfficeApprovalSectionTests(TestCase):
    def setUp(self):
        from .models import RepresentativeProfile

        cache.clear()
        self.admin = Account.objects.create_user("office-admin", role="admin")
        self.client = Client(enforce_csrf_checks=True)
        self.client.force_login(self.admin)
        self.rep = Account.objects.create_user("office-representative", role="representative",
                                               password=_FIXTURE_CREDENTIAL_1, is_active=False)
        RepresentativeProfile.objects.create(account=self.rep, status="pending", employer_type="company",
                                             employer_name="Synthetic employer")
        self.providers = {}
        for kind in ("lab", "nurse_male", "nurse_female"):
            account = Account.objects.create_user("office-" + kind, role="home_service_provider",
                                                  password=_FIXTURE_CREDENTIAL_1, is_active=False)
            HomeProvider.objects.create(account=account, kind=kind)
            self.providers[kind] = account

    def post_form(self, path, data):
        csrf = self.client.cookies["csrftoken"].value
        return self.client.post(path, {**data, "csrfmiddlewaretoken": csrf}, secure=True,
                                HTTP_ORIGIN="https://testserver")

    def check_workflow(self, account, section, action):
        from django.utils import timezone
        from .models import CredentialReview

        page = self.client.get(section, secure=True)
        office = f"/portal/admin/accounts/{account.pk}/office-approval"
        self.assertContains(page, office)
        self.assertContains(page, "لم يُسجّل اعتماد مكتبي")
        blocked = self.post_form(section, action)
        self.assertEqual(blocked.status_code, 409)
        self.assertContains(blocked, "الاعتماد المكتبي", status_code=409)
        account.refresh_from_db()
        self.assertFalse(account.is_active)

        today = timezone.localdate()
        form = {"return_to_section": "yes", "office_expires": (today + timedelta(days=30)).isoformat()}
        self.assertRedirects(self.post_form(office, form), section, fetch_redirect_response=False)
        self.assertContains(self.client.get(section, secure=True), "أكد المراجعة المكتبية")
        self.assertFalse(CredentialReview.objects.filter(provider=account).exists())
        expired = {**form, "office_confirm": "on", "office_expires": (today - timedelta(days=1)).isoformat()}
        self.assertRedirects(self.post_form(office, expired), section, fetch_redirect_response=False)
        self.assertFalse(CredentialReview.objects.filter(provider=account).exists())

        self.assertRedirects(self.post_form(office, {**form, "office_confirm": "on"}), section,
                             fetch_redirect_response=False)
        self.assertContains(self.client.get(section, secure=True), "الاعتماد ساري الصلاحية")
        account.refresh_from_db()
        self.assertFalse(account.is_active)
        self.assertRedirects(self.post_form(section, action), section, fetch_redirect_response=False)
        account.refresh_from_db()
        self.assertTrue(account.is_active)
        review = CredentialReview.objects.get(provider=account)
        self.assertEqual(review.reviewer, self.admin)

    def test_representative_office_approval_before_activation(self):
        from .models import RepresentativeProfile

        self.check_workflow(self.rep, "/portal/rep-admin",
                            {"operation": 0, "record": self.rep.pk, "status": "approved"})
        self.assertEqual(RepresentativeProfile.objects.get(account=self.rep).status, "approved")

    def test_lab_and_nurses_office_approval_before_activation(self):
        for kind, account in self.providers.items():
            with self.subTest(kind=kind):
                category = "laboratory" if kind == "lab" else "nursing"
                self.check_workflow(account, "/portal/home-admin?kind=" + category,
                                    {"operation": 1, "record": account.pk})
