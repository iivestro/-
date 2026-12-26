from datetime import datetime, time

from django.core.cache import cache
from django.test import Client, TestCase

from booking.contracts import BAGHDAD
from .models import Account, Clinic, Shift


class SchedulePortalTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.doctor = Account.objects.create_user("fixture-doctor", role="doctor", full_name="Synthetic Doctor")
        cls.center = Account.objects.create_user("fixture-center", role="medical_center")
        cls.center_doctor = Account.objects.create_user("fixture-center-doctor", role="center_doctor",
                                                        full_name="Synthetic Center Doctor")
        cls.patient = Account.objects.create_user("fixture-patient")
        cls.another_patient = Account.objects.create_user("fixture-another-patient")
        cls.clinic = Clinic.objects.create(doctor=cls.doctor, daily_limit=3)
        cls.center_clinic = Clinic.objects.create(doctor=cls.center_doctor, center=cls.center, daily_limit=5)
        cls.day = datetime.now(BAGHDAD).date()
        cls.weekday = cls.day.isoweekday() % 7
        Shift.objects.create(clinic=cls.clinic, weekday=cls.weekday, starts=time(8), ends=time(15))

    def setUp(self):
        cache.clear()
        self.browser = Client(enforce_csrf_checks=True)

    def save(self, clinic, **overrides):
        path = f"/portal/clinic-schedules/{clinic.pk}"
        self.browser.get(path, secure=True)
        data = {"csrfmiddlewaretoken": self.browser.cookies["csrftoken"].value,
                "daily_limit": "1", "form-TOTAL_FORMS": "2", "form-INITIAL_FORMS": "1",
                "form-0-weekday": str(self.weekday), "form-0-starts": "08:00", "form-0-ends": "13:00",
                "form-0-is_available": "on", "form-1-is_available": "on"}
        data.update(overrides)
        return self.browser.post(path, data, secure=True, HTTP_ORIGIN="https://testserver")

    def test_doctor_saves_hours_that_enforce_booking_capacity(self):
        self.browser.force_login(self.doctor)
        self.assertContains(self.browser.get("/doctor.html"), 'href="/portal/clinic-schedules"')
        self.assertContains(self.browser.get("/portal/clinic-schedules"), "Synthetic Doctor")
        self.assertNotContains(self.browser.get("/portal/clinic-schedules"), "Synthetic Center Doctor")
        saved = self.save(self.clinic)
        self.assertEqual(saved.status_code, 302)
        self.assertContains(self.browser.get(saved.url), "حُفظ جدول المواعيد")
        self.clinic.refresh_from_db()
        self.assertEqual(self.clinic.daily_limit, 1)
        self.assertEqual(self.clinic.shift_set.get().ends, time(13))

        payload = {"kind": "doctor", "doctor_id": str(self.clinic.pk), "requested_date": self.day.isoformat()}
        for account, status in ((self.patient, 201), (self.another_patient, 409)):
            booking = Client()
            booking.force_login(account)
            self.assertEqual(booking.post("/v2/bookings", payload, content_type="application/json").status_code, status)

    def test_clinic_scope_applies_to_both_center_roles_and_forms(self):
        for account in (self.center, self.center_doctor):
            self.browser.force_login(account)
            self.assertContains(self.browser.get("/portal/clinic-schedules"), "Synthetic Center Doctor")
            self.assertEqual(self.browser.get(f"/portal/clinic-schedules/{self.center_clinic.pk}").status_code, 200)
            self.assertEqual(self.browser.get(f"/portal/clinic-schedules/{self.clinic.pk}").status_code, 404)
            self.assertEqual(self.save(self.clinic).status_code, 404)
        self.browser.force_login(self.patient)
        self.assertEqual(self.browser.get("/portal/clinic-schedules").status_code, 403)
        self.assertEqual(self.browser.get(f"/portal/clinic-schedules/{self.clinic.pk}").status_code, 403)

    def test_center_schedule_is_saved_and_limited_to_available_catalog(self):
        path = f"/v2/clinics/{self.center_clinic.pk}/schedule"
        self.browser.force_login(self.center)
        self.assertEqual(self.browser.get(f"/portal/clinic-schedules/{self.center_clinic.pk}", secure=True).status_code, 200)
        self.assertIn("csrftoken", self.browser.cookies)
        self.assertEqual(self.browser.post(f"/portal/clinic-schedules/{self.center_clinic.pk}", {}, secure=True, HTTP_ORIGIN="https://testserver", HTTP_X_CSRFTOKEN=self.browser.cookies["csrftoken"].value).status_code, 403)
        self.browser.force_login(self.center_doctor)
        saved = self.save(self.center_clinic, **{"form-INITIAL_FORMS": "0"})
        self.assertEqual(saved.status_code, 302)
        self.assertContains(self.browser.get(saved.url), "حُفظ جدول المواعيد")
        self.browser.force_login(self.patient)
        schedule = self.browser.get(path).json()
        self.assertEqual(schedule["daily_limit"], 1)
        self.assertEqual(schedule["shifts"][0]["ends"], "13:00:00")
        self.assertEqual(self.browser.get(f"/v2/clinics/{self.clinic.pk}/schedule").status_code, 200)
        self.center.is_active = False
        self.center.save(update_fields=["is_active"])
        self.assertEqual(self.browser.get(path).status_code, 404)
        self.browser.force_login(self.center_doctor)
        self.assertEqual(self.browser.get(path).status_code, 200)

    def test_rejected_or_overlapping_hours_preserve_previous_schedule(self):
        self.browser.force_login(self.doctor)
        invalid = self.save(self.clinic, **{"form-1-weekday": str(self.weekday), "form-1-starts": "10:00",
                                          "form-1-ends": "16:00"})
        self.assertEqual(invalid.status_code, 400)
        self.clinic.refresh_from_db()
        self.assertEqual(self.clinic.daily_limit, 3)
        self.assertEqual(self.clinic.shift_set.get().ends, time(15))

    def test_managed_clinic_listing_excludes_unowned_and_inactive_clinics(self):
        url = "/v2/clinics/managed"
        self.assertEqual(self.browser.get(url).status_code, 403)
        for account, clinic in ((self.doctor, self.clinic), (self.center, self.center_clinic),
                                (self.center_doctor, self.center_clinic)):
            self.browser.force_login(account)
            response = self.browser.get(url)
            self.assertEqual(response.status_code, 200)
            self.assertEqual([row["doctor_id"] for row in response.json()["results"]], [str(clinic.pk)])
        self.center_doctor.is_active = False
        self.center_doctor.save(update_fields=["is_active"])
        self.browser.force_login(self.center)
        self.assertEqual(self.browser.get(url).json()["results"], [])
        self.browser.force_login(self.patient)
        self.assertEqual(self.browser.get(url).status_code, 403)
