from unittest.mock import patch
from django.test import SimpleTestCase
from .tasks import clear_expired_sessions


class BackgroundTaskTests(SimpleTestCase):
    @patch("native.tasks.call_command")
    def test_session_cleanup(self, command):
        clear_expired_sessions.run()
        command.assert_called_once_with("clearsessions")


from datetime import timedelta
from django.test import TestCase
from django.utils import timezone
from .models import Account, Appointment, Clinic, Notice
from .tasks import remind_appointments


class AppointmentReminderTests(TestCase):
    def setUp(self):
        self.patient = Account.objects.create(username="reminder-patient")
        doctor = Account.objects.create(username="reminder-doctor", role="doctor")
        self.clinic = Clinic.objects.create(doctor=doctor, daily_limit=1000)
        self.now = timezone.now()

    def booking(self, minutes, status="confirmed"):
        patient = Account.objects.create(username=f"patient-{minutes}-{status}")
        return Appointment.objects.create(
            patient=patient, clinic=self.clinic, status=status,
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
        patients = Account.objects.bulk_create([
            Account(username=f"batch-{i}") for i in range(501)
        ])
        Appointment.objects.bulk_create([
            Appointment(patient=patient, clinic=self.clinic, status="confirmed",
                        requested_date=self.now.date(),
                        appointment_at=self.now + timedelta(minutes=30))
            for patient in patients
        ])
        remind_appointments.run()
        self.assertEqual(Notice.objects.count(), 501)
        remind_appointments.run()
        self.assertEqual(Notice.objects.count(), 501)


class MembershipExpiryTests(TestCase):
    def test_expiry_notice_once_and_exclusions(self):
        from zoneinfo import ZoneInfo
        from .models import Membership
        from .tasks import notify_expired_memberships
        today = timezone.localdate(timezone=ZoneInfo("Asia/Baghdad"))
        for name, role, offset in [
            ("expired", "doctor", -1), ("valid", "doctor", 0),
            ("patient", "patient", -1), ("admin", "admin", -1),
        ]:
            account = Account.objects.create(username=name, role=role)
            Membership.objects.create(account=account, starts=today-timedelta(days=30),
                                      ends=today+timedelta(days=offset))
        notify_expired_memberships.run()
        notify_expired_memberships.run()
        self.assertEqual(Notice.objects.count(), 1)
        self.assertEqual(Notice.objects.get().recipient.username, "expired")
        self.assertTrue(Account.objects.get(username="expired").is_active)


    def test_expired_membership_denied_and_renewal_restores_permission(self):
        from types import SimpleNamespace
        from .models import Membership
        from .permissions import CurrentMembership
        today = timezone.localdate()
        account = Account.objects.create(username="renewal-doctor", role="doctor")
        Membership.objects.create(account=account, starts=today-timedelta(days=30),
                                  ends=today-timedelta(days=1))
        permission = CurrentMembership()
        def allowed():
            return permission.has_permission(
                SimpleNamespace(user=Account.objects.get(pk=account.pk)), None)
        self.assertFalse(allowed())
        Membership.objects.filter(account=account).update(ends=today)
        self.assertTrue(allowed())
        Membership.objects.filter(account=account).update(ends=today+timedelta(days=30))
        self.assertTrue(allowed())
        self.assertTrue(Account.objects.get(pk=account.pk).is_active)


class TemporaryUploadCleanupTests(SimpleTestCase):
    def test_request_close_removes_only_its_temporary_upload(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory
        from django.core.files.uploadedfile import TemporaryUploadedFile
        from django.http import HttpRequest
        from django.utils.datastructures import MultiValueDict
        with TemporaryDirectory() as directory, self.settings(FILE_UPLOAD_TEMP_DIR=directory):
            upload = TemporaryUploadedFile("report.pdf", "application/pdf", 4, None)
            other = TemporaryUploadedFile("other.pdf", "application/pdf", 4, None)
            try:
                upload.write(b"test")
                path = Path(upload.temporary_file_path())
                other_path = Path(other.temporary_file_path())
                permanent = Path(directory) / "permanent.pdf"
                permanent.write_bytes(b"keep")
                request = HttpRequest()
                request._files = MultiValueDict({"file": [upload]})
                self.assertTrue(path.exists())
                request.close()
                self.assertFalse(path.exists())
                self.assertTrue(other_path.exists())
                self.assertEqual(permanent.read_bytes(), b"keep")
            finally:
                upload.close()
                other.close()
