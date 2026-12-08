from datetime import timedelta
from unittest.mock import patch

from django.test import SimpleTestCase, TestCase
from django.utils import timezone

from .models import Account, Appointment, Clinic, Notice
from .tasks import clear_expired_sessions, remind_appointments


class BackgroundTaskTests(SimpleTestCase):
    @patch("native.tasks.call_command")
    def test_session_cleanup(self, command):
        clear_expired_sessions.run()
        command.assert_called_once_with("clearsessions")


class AppointmentReminderTests(TestCase):
    def setUp(self):
        self.patient = Account.objects.create(username="reminder-patient")
        doctor = Account.objects.create(username="reminder-doctor", role="doctor")
        self.clinic = Clinic.objects.create(doctor=doctor, daily_limit=1000)
        self.now = timezone.now()

    def booking(self, minutes, status="confirmed"):
        patient = Account.objects.create(username=f"patient-{minutes}-{status}")
        return Appointment.objects.create(
            patient=patient,
            clinic=self.clinic,
            status=status,
            requested_date=self.now.date(),
            appointment_at=self.now + timedelta(minutes=minutes),
        )

    def test_eligibility_and_idempotency(self):
        eligible = self.booking(30)
        self.booking(20, "cancelled")
        self.booking(25, "pending")
        self.booking(90)
        self.booking(-10)
        inactive = self.booking(35)
        inactive.patient.is_active = False
        inactive.patient.save(update_fields=["is_active"])
        remind_appointments.run()
        remind_appointments.run()
        self.assertEqual(Notice.objects.count(), 1)
        self.assertEqual(Notice.objects.get().recipient_id, eligible.patient_id)

    def test_rescheduled_booking(self):
        booking = self.booking(30)
        remind_appointments.run()
        booking.appointment_at = self.now + timedelta(minutes=45)
        booking.save(update_fields=["appointment_at"])
        remind_appointments.run()
        remind_appointments.run()
        self.assertEqual(Notice.objects.filter(recipient=booking.patient).count(), 2)

    def test_more_than_one_candidate_batch(self):
        patients = Account.objects.bulk_create([Account(username=f"batch-{i}") for i in range(501)])
        Appointment.objects.bulk_create(
            [
                Appointment(
                    patient=patient,
                    clinic=self.clinic,
                    status="confirmed",
                    requested_date=self.now.date(),
                    appointment_at=self.now + timedelta(minutes=30),
                )
                for patient in patients
            ]
        )
        remind_appointments.run()
        self.assertEqual(Notice.objects.count(), 501)
        remind_appointments.run()
        self.assertEqual(Notice.objects.count(), 501)
