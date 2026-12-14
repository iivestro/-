from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth import authenticate
from django.db import DatabaseError, transaction
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from .models import Account, Appointment, Clinic, MedicalAccessAudit


@override_settings(ALLOWED_HOSTS=["testserver"], HADER_LIMIT_REDIS_URL="",
                   HADER_REQUIRE_POLICIES=False, HADER_REQUIRE_PROVIDER_CREDENTIALS=False,
                   CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}})
class MedicalSecurityReviewTests(TestCase):
    def setUp(self):
        self.patient = Account.objects.create_user(
            username="+9647701234567", password="Test-only-pass-123", full_name="Synthetic Person", role="patient")
        self.doctor = Account.objects.create_user(username="review-doctor", role="doctor")
        self.clinic = Clinic.objects.create(doctor=self.doctor, daily_limit=10)
        self.api = APIClient()
        self.api.force_login(self.doctor)
        self.route = f"/v2/clinical/patients/{self.patient.pk}/records"

    def test_full_name_does_not_authenticate(self):
        self.assertIsNone(authenticate(username=self.patient.full_name, password="Test-only-pass-123"))
        self.assertEqual(authenticate(username=self.patient.username, password="Test-only-pass-123"), self.patient)
        with patch("native.authentication.allow_login_attempt", return_value=False):
            self.assertIsNone(authenticate(username=self.patient.username, password="Test-only-pass-123"))

    def test_only_recent_confirmed_or_completed_care_is_authorized_and_audited(self):
        row = Appointment.objects.create(clinic=self.clinic, patient=self.patient,
                                         requested_date=timezone.localdate(), appointment_at=timezone.now())
        self.assertEqual(self.api.get(self.route).status_code, 404)
        row.status = "confirmed"
        row.save(update_fields=["status"])
        self.assertEqual(self.api.get(self.route).status_code, 200)
        event = MedicalAccessAudit.objects.get(patient_id=self.patient.pk, actor_id=self.doctor.pk)
        self.assertTrue(event.request_id)
        with self.assertRaises(DatabaseError), transaction.atomic():
            MedicalAccessAudit.objects.filter(pk=event.pk).delete()
        row.status = "completed"
        row.appointment_at = timezone.now() - timedelta(days=31)
        row.save(update_fields=["status", "appointment_at"])
        self.assertEqual(self.api.get(self.route).status_code, 404)
        self.assertEqual(MedicalAccessAudit.objects.filter(patient_id=self.patient.pk).count(), 1)
