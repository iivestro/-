from django.core.cache import cache
from django.test import Client, TestCase
from django.utils.timezone import localdate

from .models import Account, Appointment, Clinic


class AdminMetricsTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = Client()

    def test_admin_reads_live_totals_in_portal_and_api(self):
        admin = Account.objects.create_user("synthetic-admin", role="admin")
        patient = Account.objects.create_user("synthetic-patient", full_name="Private fixture name")
        Account.objects.create_user("synthetic-patient-without-booking")
        doctor = Account.objects.create_user("synthetic-doctor", role="doctor")
        Account.objects.create_user("synthetic-center-doctor", role="center_doctor")
        Account.objects.create_user("synthetic-center", role="medical_center")
        clinic = Clinic.objects.create(doctor=doctor, daily_limit=4)
        Appointment.objects.create(clinic=clinic, patient=patient, requested_date=localdate())
        Appointment.objects.create(clinic=clinic, patient=patient, requested_date=localdate(), status="cancelled")

        self.client.force_login(admin)
        self.assertContains(self.client.get("/admin.html"), 'href="/portal/admin/metrics"')
        page = self.client.get("/portal/admin/metrics", secure=True)
        self.assertContains(page, "المراجعون الذين حجزوا")
        self.assertNotContains(page, "Private fixture name")
        self.assertIn("no-store", page["Cache-Control"])
        self.assertEqual(self.client.get("/v2/admin/metrics").json(), {
            "patients": 2, "booking_patients": 1, "doctors": 2, "bookings": 2,
        })

        Appointment.objects.all().delete()
        self.assertEqual(self.client.get("/v2/admin/metrics").json()["bookings"], 0)

    def test_only_administration_can_read_totals(self):
        routes = ("/portal/admin/metrics", "/v2/admin/metrics")
        for route in routes:
            self.assertEqual(self.client.get(route).status_code, 403)
        for role in ("patient", "doctor", "center_doctor", "medical_center", "representative",
                     "home_service_provider", "emergency_doctor", "staff"):
            self.client.force_login(Account.objects.create_user("synthetic-" + role, role=role))
            with self.subTest(role=role):
                for route in routes:
                    self.assertEqual(self.client.get(route).status_code, 403)
