from datetime import timedelta
from django.test import TestCase, override_settings
from django.utils import timezone
from .models import Account, Appointment, CenterProfile, Clinic, Shift


@override_settings(HADER_REQUIRE_PROVIDER_CREDENTIALS=False)
class ProfessionalOverviewTests(TestCase):
    def setUp(self):
        self.center = Account.objects.create_user("overview-center", role="medical_center")
        self.other_center = Account.objects.create_user("overview-other-center", role="medical_center")
        CenterProfile.objects.create(account=self.center, name="Fixture center", city="Najaf")
        self.doctor = Account.objects.create_user("overview-doctor", role="center_doctor", full_name="Fixture doctor")
        self.other = Account.objects.create_user("overview-other", role="center_doctor")
        self.clinic = Clinic.objects.create(doctor=self.doctor, center=self.center, daily_limit=20,
                                           qualification="Fixture qualification", specialty_name="Internal")
        self.outside = Clinic.objects.create(doctor=self.other, center=self.other_center, daily_limit=2)
        self.patient = Account.objects.create_user("overview-patient", role="patient")
        self.today = timezone.localdate()
        Shift.objects.create(clinic=self.clinic, weekday=self.today.isoweekday() % 7, starts="10:00", ends="12:00")
        Appointment.objects.create(clinic=self.clinic, patient=self.patient, requested_date=self.today)
        Appointment.objects.create(clinic=self.clinic, patient=self.patient, requested_date=self.today + timedelta(days=1))
        Appointment.objects.create(clinic=self.outside, patient=self.patient, requested_date=self.today)

    def test_center_scope_counts_and_schedule(self):
        self.client.force_login(self.center)
        response = self.client.get("/v2/clinics/center-overview")
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["totals"], {"bookings": 2, "today_bookings": 1, "pending": 2, "confirmed": 0, "doctors": 1})
        self.assertEqual(data["profile"]["name"], "Fixture center")
        self.assertEqual(len(data["results"]), 1)
        doctor = data["results"][0]
        self.assertEqual(doctor["id"], str(self.clinic.pk))
        self.assertEqual(doctor["bookings"], 2)
        self.assertEqual(doctor["shifts"][0]["starts"], "10:00:00")
        self.assertEqual(self.client.put("/v2/clinics/center-overview", {}, "application/json").status_code, 405)
        self.assertEqual(self.client.put(f"/v2/clinics/{self.clinic.pk}/schedule", {}, "application/json").status_code, 403)

    def test_doctor_sees_only_own_profile_and_cannot_edit(self):
        self.client.force_login(self.doctor)
        response = self.client.get("/v2/clinics/profile")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["qualification"], "Fixture qualification")
        self.assertEqual(response.json()["practice"], "Fixture center")
        self.assertEqual(self.client.put("/v2/clinics/profile", {"qualification": "Not allowed"}, "application/json").status_code, 405)
        self.assertEqual(self.client.get("/v2/clinics/center-overview").status_code, 403)
        self.client.force_login(self.patient)
        self.assertEqual(self.client.get("/v2/clinics/profile").status_code, 403)
        self.assertEqual(self.client.get("/v2/clinics/center-overview").status_code, 403)

    def test_patient_books_third_day_after_doctor_saves_hours(self):
        from datetime import datetime
        from booking.contracts import BAGHDAD
        day = datetime.now(BAGHDAD).date() + timedelta(days=2)
        self.client.force_login(self.doctor)
        route = f"/v2/clinics/{self.clinic.pk}/schedule"
        response = self.client.put(route, {
            "daily_limit": 20,
            "shifts": [{"weekday": day.isoweekday() % 7, "starts": "10:00", "ends": "12:00",
                        "daily_limit": None, "is_available": True}],
        }, "application/json")
        self.assertEqual(response.status_code, 204)
        self.client.force_login(self.patient)
        listing = self.client.get(f"/v2/catalog/doctors?center={self.center.pk}").json()["results"]
        self.assertEqual(listing[0]["qualification"], "Fixture qualification")
        self.assertEqual(listing[0]["center_name"], "Fixture center")
        schedule = self.client.get(route).json()
        self.assertEqual(schedule["booking_days"][2], {"day": day.isoformat(), "status": "available"})
        response = self.client.post("/v2/bookings", {
            "kind": "center", "center_id": str(self.center.pk),
            "doctor_id": str(self.doctor.pk), "requested_date": day.isoformat(),
        }, "application/json")
        self.assertEqual(response.status_code, 201)
        self.assertTrue(Appointment.objects.filter(clinic=self.clinic, patient=self.patient,
                                                  requested_date=day, status="pending").exists())
