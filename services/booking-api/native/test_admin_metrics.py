from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from django.core.cache import cache
from django.test import Client, TestCase
from django.utils.timezone import localdate

from booking.contracts import BAGHDAD

from .models import Account, Appointment, Clinic
from .admin_metrics import chart_series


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
        routes = ("/portal/admin/metrics", "/v2/admin/metrics", "/v2/admin/metrics/trends")
        for route in routes:
            self.assertEqual(self.client.get(route).status_code, 403)
        for role in ("patient", "doctor", "center_doctor", "medical_center", "representative",
                     "home_service_provider", "emergency_doctor", "staff"):
            self.client.force_login(Account.objects.create_user("synthetic-" + role, role=role))
            with self.subTest(role=role):
                for route in routes:
                    self.assertEqual(self.client.get(route).status_code, 403)


    def test_daily_activity_counts_creation_time_in_baghdad_and_fills_empty_days(self):
        now = datetime(2026, 12, 3, 21, 30, tzinfo=timezone.utc)
        today = now.astimezone(BAGHDAD).date()
        admin = Account.objects.create_user("trend-admin", role="admin")
        patient = Account.objects.create_user("trend-patient", date_joined=now)
        doctor = Account.objects.create_user("trend-doctor", role="center_doctor", date_joined=now)
        Account.objects.create_user("old-patient", date_joined=now - timedelta(days=30))
        Account.objects.create_user("trend-center", role="medical_center", date_joined=now)
        clinic = Clinic.objects.create(doctor=doctor, daily_limit=4)
        Appointment.objects.create(clinic=clinic, patient=patient, requested_date=today + timedelta(days=1),
                                   created_at=now, status="cancelled")
        Appointment.objects.create(clinic=clinic, patient=patient, requested_date=today, created_at=None)
        self.client.force_login(admin)
        with patch("native.admin_metrics.timezone.localdate", return_value=today):
            response = self.client.get("/v2/admin/metrics/trends")
            self.assertEqual(response.status_code, 200)
            payload = response.json()
            self.assertEqual(payload["timezone"], "Asia/Baghdad")
            self.assertEqual(len(payload["days"]), 30)
            self.assertEqual(payload["days"][0], {"date": (today - timedelta(days=29)).isoformat(),
                                                 "patients": 0, "doctors": 0, "bookings": 0})
            self.assertEqual(payload["days"][-1], {"date": today.isoformat(), "patients": 1,
                                                  "doctors": 1, "bookings": 1})
            self.assertEqual(sum(day["bookings"] for day in payload["days"]), 1)
            self.assertContains(self.client.get("/portal/admin/metrics"), "نشاط آخر 30 يوماً")

    def test_chart_uses_real_daily_values_and_empty_series(self):
        days = [{"date": "2026-12-01", "patients": 0, "bookings": 2, "doctors": 0},
                {"date": "2026-12-02", "patients": 3, "bookings": 0, "doctors": 0}]
        charts = {chart["key"]: chart for chart in chart_series(days)}
        self.assertEqual(charts["patients"]["peak"], 3)
        self.assertEqual(charts["patients"]["today"], 3)
        self.assertEqual(charts["bookings"]["total"], 2)
        self.assertEqual(charts["bookings"]["markers"][0]["value"], 2)
        self.assertEqual(charts["doctors"]["total"], 0)
        self.assertEqual(charts["doctors"]["markers"], [])
        self.assertEqual(chart_series([]), [])
