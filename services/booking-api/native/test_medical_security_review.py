from datetime import timedelta
from unittest.mock import patch
from secrets import token_urlsafe

from django.contrib.auth import authenticate
from django.db import DatabaseError, transaction
from django.core.management.base import CommandError
from .management.commands.resolve_erasure import remove_account
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from .models import Account, Appointment, Clinic, MedicalAccessAudit, Ticket, VerifiedErasure, ErasureReceipt


@override_settings(ALLOWED_HOSTS=["testserver"], HADER_LIMIT_REDIS_URL="",
                   HADER_REQUIRE_POLICIES=False, HADER_REQUIRE_PROVIDER_CREDENTIALS=False,
                   CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}})
class MedicalSecurityReviewTests(TestCase):
    def setUp(self):
        self.credential = token_urlsafe(24)
        self.patient = Account.objects.create_user(
            username="+9647701234567", password=self.credential, full_name="Synthetic Person", role="patient")
        self.doctor = Account.objects.create_user(username="review-doctor", role="doctor")
        self.clinic = Clinic.objects.create(doctor=self.doctor, daily_limit=10)
        self.api = APIClient()
        self.api.force_login(self.doctor)
        self.route = f"/v2/clinical/patients/{self.patient.pk}/records"

    def test_full_name_does_not_authenticate(self):
        self.assertIsNone(authenticate(username=self.patient.full_name, password=self.credential))
        self.assertEqual(authenticate(username=self.patient.username, password=self.credential), self.patient)
        with patch("native.authentication.allow_login_attempt", return_value=False):
            self.assertIsNone(authenticate(username=self.patient.username, password=self.credential))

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

    def test_future_or_unscheduled_appointments_do_not_authorize_access(self):
        appointment = Appointment.objects.create(
            clinic=self.clinic, patient=self.patient, status="confirmed",
            requested_date=timezone.localdate() + timedelta(days=14),
            appointment_at=timezone.now() + timedelta(days=14))
        self.assertEqual(self.api.get(self.route).status_code, 404)
        appointment.appointment_at = None
        appointment.save(update_fields=["appointment_at"])
        self.assertEqual(self.api.get(self.route).status_code, 404)
        appointment.appointment_at = timezone.now() + timedelta(hours=2)
        appointment.requested_date = timezone.localdate(appointment.appointment_at)
        appointment.save(update_fields=["appointment_at", "requested_date"])
        self.assertEqual(self.api.get(self.route).status_code, 200)
        appointment.status = "cancelled"
        appointment.save(update_fields=["status"])
        self.assertEqual(self.api.get(self.route).status_code, 404)

    def test_erasure_requires_independent_shared_care_release(self):
        ticket = Ticket.objects.create(owner=self.patient, subject="Synthetic", body="Synthetic")
        VerifiedErasure.objects.create(account=self.patient, ticket=ticket)
        Appointment.objects.create(clinic=self.clinic, patient=self.patient,
                                   requested_date=timezone.localdate() - timedelta(days=31),
                                   status="completed", appointment_at=timezone.now() - timedelta(days=31))
        identity = str(self.patient.pk)
        digest = "0" * 64
        with self.assertRaises(CommandError):
            remove_account(ticket.pk, identity, digest)
        self.assertTrue(Account.objects.filter(pk=self.patient.pk).exists())
        remove_account(ticket.pk, identity, digest, release_shared_care=True)
        self.assertFalse(Account.objects.filter(pk=self.patient.pk).exists())
        self.assertTrue(ErasureReceipt.objects.filter(pk=ticket.pk).exists())
