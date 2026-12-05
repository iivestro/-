"""Defensive role-boundary regressions; synthetic fixtures only."""
from datetime import timedelta
from django.core.cache import cache
from django.test import TestCase, Client
from django.utils.timezone import localdate, now
from .models import Account, Appointment, Clinic, History, Membership, Notice, Record


class SecurityBoundaryTests(TestCase):
    def setUp(self):
        cache.clear()
        self.patient = Account.objects.create_user("security-patient")
        self.other = Account.objects.create_user("security-other")
        self.doctor = Account.objects.create_user("security-doctor", role="doctor")
        self.other_doctor = Account.objects.create_user("security-other-doctor", role="doctor")
        self.clinic = Clinic.objects.create(doctor=self.doctor, daily_limit=2)
        self.history = History.objects.create(patient=self.patient, chronic_conditions="synthetic confidential fixture")
        self.record = Record.objects.create(patient=self.patient, title="synthetic record")
        self.booking = Appointment.objects.create(patient=self.patient, clinic=self.clinic, requested_date=localdate(), status="confirmed")

    def test_sensitive_responses_disable_cache_even_without_proxy(self):
        self.client.force_login(self.patient)
        for path in ("/v2/session", "/v2/medical/history", "/v2/medical/records", "/v2/bookings", "/v2/notifications"):
            response = self.client.get(path)
            self.assertEqual(response.status_code, 200)
            self.assertIn("no-store", response["Cache-Control"])
            self.assertIn("private", response["Cache-Control"])
            self.assertEqual(response["X-Content-Type-Options"], "nosniff")
        self.client.logout()
        response = self.client.get("/v2/medical/history")
        self.assertEqual(response.status_code, 403)
        self.assertIn("no-store", response["Cache-Control"])

    def test_record_and_history_access_bound_to_owner_or_clinician(self):
        path = f"/v2/clinical/patients/{self.patient.pk}/records"
        self.client.force_login(self.doctor)
        response = self.client.get(path)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["history"]["chronic_conditions"], self.history.chronic_conditions)
        self.client.force_login(self.other_doctor)
        self.assertEqual(self.client.get(path).status_code, 404)
        self.assertEqual(self.client.get(path + "/" + str(self.record.pk)).status_code, 404)
        self.client.force_login(self.other)
        self.assertEqual(self.client.get("/v2/medical/records/" + str(self.record.pk)).status_code, 404)
        self.assertIsNone(self.client.get("/v2/medical/history").json()["data"])
        self.booking.status = "cancelled"
        self.booking.save(update_fields=["status"])
        self.client.force_login(self.doctor)
        self.assertEqual(self.client.get(path).status_code, 404)

    def test_clinical_record_access_expires_for_old_bookings(self):
        path = f"/v2/clinical/patients/{self.patient.pk}/records"
        self.client.force_login(self.doctor)
        with self.settings(HADER_CLINICAL_RECORD_ACCESS_DAYS=30):
            self.booking.created_at = now()-timedelta(days=31)
            # Even a recent scheduling date cannot restore expired clinical access.
            self.booking.requested_date = localdate()
            for status in ("pending", "confirmed", "completed"):
                self.booking.status = status
                self.booking.save(update_fields=["created_at", "requested_date", "status"])
                self.assertEqual(self.client.get(path).status_code, 404)
                self.assertEqual(self.client.get(path + "/" + str(self.record.pk)).status_code, 404)
            self.booking.created_at = now()-timedelta(days=29)
            self.booking.save(update_fields=["created_at"])
            self.assertEqual(self.client.get(path).status_code, 200)
            self.booking.created_at = None
            self.booking.save(update_fields=["created_at"])
            self.assertEqual(self.client.get(path).status_code, 404)

    def test_expired_booking_cannot_restore_chart_through_decision(self):
        from booking.contracts import BAGHDAD
        from .models import Shift
        from datetime import time
        stamp = (now().astimezone(BAGHDAD) + timedelta(days=1)).replace(hour=12, minute=0, second=0, microsecond=0)
        Shift.objects.create(clinic=self.clinic, weekday=stamp.date().isoweekday() % 7,
                             starts=time(8), ends=time(18), is_available=True)
        self.client.force_login(self.doctor)
        chart = f"/portal/charts/{self.patient.pk}"
        path = f"/v2/clinical/patients/{self.patient.pk}/records"
        with self.settings(HADER_CLINICAL_RECORD_ACCESS_DAYS=30):
            old = now()-timedelta(days=31)
            for state, action in (("pending", "confirm"), ("confirmed", "reschedule")):
                Appointment.objects.filter(pk=self.booking.pk).update(created_at=old, requested_date=localdate()-timedelta(days=31), status=state)
                payload = {"kind": "doctor", "action": action, "appointment_id": str(self.booking.pk), "appointment_at": stamp.isoformat()}
                response = self.client.post("/v2/bookings/decision", payload, "application/json")
                self.assertEqual(response.status_code, 409)
                self.assertEqual(self.client.get(path).status_code, 404)
                self.assertEqual(self.client.get(path + "/" + str(self.record.pk)).status_code, 404)
                self.assertNotContains(self.client.get("/portal/bookings"), chart)
                self.booking.refresh_from_db()
                self.assertEqual(self.booking.created_at, old)
                self.assertEqual(self.booking.status, state)
            # A recent booking still supports a normal scheduling decision.
            Appointment.objects.filter(pk=self.booking.pk).update(created_at=now(), requested_date=localdate(), status="pending")
            payload["action"] = "confirm"
            self.assertEqual(self.client.post("/v2/bookings/decision", payload, "application/json").status_code, 200)
            self.assertEqual(self.client.get(path).status_code, 200)
            self.assertContains(self.client.get("/portal/bookings"), chart)

    def test_patient_cannot_use_admin_operations_or_modify_others(self):
        self.client.force_login(self.patient)
        for path in ("/v2/admin/home/providers", "/v2/admin/representatives", "/v2/admin/locations"):
            self.assertEqual(self.client.get(path).status_code, 403)
        response = self.client.put(f"/v2/admin/subscriptions/{self.doctor.pk}",
                                   {"starts":localdate().isoformat(),"ends":localdate().isoformat()}, "application/json")
        self.assertEqual(response.status_code, 403)
        self.assertFalse(Membership.objects.filter(account=self.doctor).exists())
        self.assertEqual(self.client.put(f"/v2/admin/profiles/{self.other.pk}/phone",
                         {"phone":"07700000001"}, "application/json").status_code, 403)

    def test_cross_account_notice_read_denied(self):
        notice = Notice.objects.create(recipient=self.other, body="synthetic private notice")
        self.client.force_login(self.patient)
        self.assertEqual(self.client.put(f"/v2/notifications/{notice.pk}/read").status_code, 404)
        self.assertNotIn(str(notice.pk), [str(row["id"]) for row in self.client.get("/v2/notifications").json()["results"]])

    def test_expired_provider_denied_protected_api(self):
        today = localdate()
        Membership.objects.create(account=self.doctor, starts=today-timedelta(days=30), ends=today-timedelta(days=1))
        self.client.force_login(self.doctor)
        self.assertEqual(self.client.get("/v2/bookings").status_code, 403)
        self.assertEqual(self.client.get("/v2/queue").status_code, 403)

    def test_authenticated_write_requires_csrf(self):
        browser = Client(enforce_csrf_checks=True)
        browser.force_login(self.patient)
        self.assertEqual(browser.put("/v2/medical/history", {"chronic_conditions":"wrong","current_complaints":""}, "application/json").status_code, 403)
        self.history.refresh_from_db()
        self.assertEqual(self.history.chronic_conditions, "synthetic confidential fixture")
