from datetime import timedelta

from django.core.cache import cache
from django.test import TestCase
from django.utils import timezone

from .models import Account, Appointment, CenterProfile, Clinic, Contact, HomeProvider, HomeRequest, Notice


class AdminBookingTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.admin = Account.objects.create_user("listing-admin", role="admin")
        cls.patient = Account.objects.create_user("+9647700000021", full_name="<b>Patient Name</b>",
                                                 age=37, governorate="Najaf")
        cls.doctor = Account.objects.create_user("listed-independent", full_name="Independent Doctor", role="doctor")
        cls.center = Account.objects.create_user("listed-center", role="medical_center")
        center_doctor = Account.objects.create_user("listed-center-doctor", full_name="Center Doctor",
                                                    role="center_doctor")
        CenterProfile.objects.create(account=cls.center, name="Center Registry")
        cls.independent = Clinic.objects.create(doctor=cls.doctor, specialty_name="Family medicine", daily_limit=3)
        cls.affiliated = Clinic.objects.create(doctor=center_doctor, center=cls.center,
                                               specialty_name="General practice", daily_limit=3)
        Contact.objects.create(account=cls.patient, phone="+9647700000021")
        cls.day = timezone.localdate()
        cls.stamp = timezone.now()
        cls.independent_id = Appointment.objects.create(
            clinic=cls.independent, patient=cls.patient, requested_date=cls.day,
            created_at=cls.stamp, status="confirmed", appointment_at=cls.stamp,
        ).pk
        cls.center_id = Appointment.objects.create(
            clinic=cls.affiliated, patient=cls.patient, requested_date=cls.day, status="pending",
            created_at=cls.stamp - timedelta(seconds=1),
        ).pk

    def setUp(self):
        cache.clear()

    def test_admin_searches_both_booking_kinds_without_opening_clinical_access(self):
        for account in (None, self.patient, self.doctor, self.center):
            if account is not None:
                self.client.force_login(account)
            self.assertEqual(self.client.get("/portal/admin/bookings").status_code, 403)
            self.assertEqual(self.client.get("/v2/admin/bookings").status_code, 403)
        self.client.force_login(self.admin)
        self.assertContains(self.client.get("/admin.html"), "/portal/admin/bookings")
        search = {"q": "07700000021"}
        page = self.client.get("/portal/admin/bookings", search)
        self.assertContains(page, "Independent Doctor")
        self.assertNotContains(page, ">None<")
        self.assertContains(page, "<th>اسم مقدم الخدمة</th>")
        self.assertNotContains(page, "<th>اسم الطبيب</th>")
        self.assertNotContains(page, "<th>اسم المركز الطبي</th>")
        self.assertNotContains(page, "<th>الاختصاص</th>")
        self.assertNotContains(page, "<td>Center Doctor</td>")
        self.assertContains(page, "<td>Center Registry</td>")
        self.assertContains(page, "&lt;b&gt;Patient Name&lt;/b&gt;")
        self.assertContains(page, "+9647700000021")
        self.assertIn("no-store", page["Cache-Control"])
        self.assertContains(self.client.get("/portal/admin/bookings", {**search, "kind": "center"}), "Center Registry")
        self.assertNotContains(self.client.get("/portal/admin/bookings", {"status": "confirmed"}), "Center Registry")
        self.assertEqual(self.client.get("/v2/admin/bookings", {"status": "unknown"}).status_code, 400)

    def test_cursor_uses_stable_order_across_ties_and_missing_times(self):
        Appointment.objects.bulk_create([
            Appointment(clinic=self.independent, patient=self.patient, requested_date=self.day,
                        created_at=self.stamp if n < 51 else None, status="cancelled")
            for n in range(106)
        ])
        self.client.force_login(self.admin)
        cursor = None
        ids = []
        for count in (50, 50, 8):
            params = {"cursor": cursor} if cursor else {}
            response = self.client.get("/v2/admin/bookings", params).json()
            batch = response["results"]
            self.assertEqual(len(batch), count)
            ids.extend(row["id"] for row in batch)
            cursor = response["next"]
            if cursor:
                self.assertEqual(self.client.get("/v2/admin/bookings", {"cursor": cursor, "kind": "center"}).status_code,
                                 400)
        self.assertIsNone(cursor)
        self.assertEqual(len(set(ids)), 108)
        self.assertEqual(self.client.get("/v2/admin/bookings", {"cursor": "invalid"}).status_code, 400)

    def test_clinicians_only_see_assigned_bookings_with_patient_summary(self):
        for account, booking_id, specialty in (
            (self.doctor, self.independent_id, "Family medicine"),
            (self.center, self.center_id, "General practice"),
            (self.affiliated.doctor, self.center_id, "General practice"),
        ):
            self.client.force_login(account)
            result = self.client.get("/v2/bookings").json()["results"]
            self.assertEqual(len(result), 1)
            self.assertEqual(result[0]["id"], str(booking_id))
            self.assertEqual(result[0]["patient_age"], 37)
            self.assertEqual(result[0]["patient_governorate"], "Najaf")
            self.assertEqual(result[0]["provider_specialty"], specialty)
            self.assertNotIn("patient_phone", result[0])
            self.assertContains(self.client.get("/portal/bookings"), specialty)
        self.client.force_login(self.patient)
        self.assertNotIn("patient_age", self.client.get("/v2/bookings").json()["results"][0])

    def test_admin_cancels_existing_bookings_only(self):
        url = "/portal/admin/bookings"
        provider = Account.objects.create_user("listed-lab", role="home_service_provider")
        lab = HomeProvider.objects.create(account=provider, kind="lab")
        home = HomeRequest.objects.create(patient=self.patient, provider=lab, description="fixture")
        provider2 = Account.objects.create_user("listed-nurse", role="home_service_provider")
        nurse = HomeProvider.objects.create(account=provider2, kind="nurse_female")
        visit = HomeRequest.objects.create(patient=self.patient, provider=nurse, description="fixture")
        self.client.force_login(self.patient)
        data = dict(action="cancel", confirm="on", kind="doctor", booking_id=str(self.independent_id))
        self.assertEqual(self.client.post(url, data).status_code, 403)
        self.client.force_login(self.admin)
        # The HTML portal forwards a real CSRF token to the session-authenticated API.
        self.assertContains(self.client.get(url), "csrfmiddlewaretoken")
        data["csrfmiddlewaretoken"] = self.client.cookies["csrftoken"].value
        page = self.client.get(url, {"q": "not found"})
        self.assertContains(page, "<table>")
        self.assertContains(page, "لا توجد حجوزات")
        self.assertEqual(self.client.post(url, {**data, "confirm": ""}).status_code, 400)
        for kind, pk, model in (
            ("doctor", self.independent_id, Appointment),
            ("center", self.center_id, Appointment),
            ("home", home.pk, HomeRequest),
            ("home", visit.pk, HomeRequest),
        ):
            payload = {**data, "kind": kind, "booking_id": str(pk)}
            self.assertEqual(self.client.post(url, payload).status_code, 302)
            self.assertEqual(model.objects.get(pk=pk).status, "cancelled")
            self.assertEqual(self.client.post(url, payload).status_code, 400)
        self.assertTrue(Notice.objects.filter(recipient=self.patient).exists())

    def test_unified_provider_and_patient_phone_for_home_requests(self):
        self.client.force_login(self.admin)
        for kind, name, filter_kind in (("lab", "Listed Lab", "lab"), ("nurse_female", "Listed Nurse", "nurse")):
            provider = Account.objects.create_user("listed-" + kind, role="home_service_provider", full_name=name)
            home_provider = HomeProvider.objects.create(account=provider, kind=kind)
            HomeRequest.objects.create(patient=self.patient, provider=home_provider, description="fixture")
            page = self.client.get("/portal/admin/bookings", {"kind": filter_kind, "q": "07700000021"})
            self.assertContains(page, f"<td>{name}</td>")
            self.assertContains(page, "+9647700000021")
            self.assertContains(page, "<th>اسم مقدم الخدمة</th>")
            self.assertNotContains(page, "<th>اسم مقدم الخدمة المنزلية</th>")
