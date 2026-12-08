from hashlib import sha256
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory

from django.test import TestCase
from PIL import Image

from .models import Account, Clinic, DoctorPortrait
from .test_transfer import fixture
from .transfer import import_snapshot


class PortraitTransferTests(TestCase):
    def setUp(self):
        self.source = fixture()
        self.doctor = self.source["doctors"][0]
        self.name = self.doctor["id"] + "/synthetic portrait.png"
        self.doctor["photo_url"] = (
            "https://export.invalid/storage/v1/object/public/doctor-photos/"
            + self.name.replace(" ", "%20")
        )
        output = BytesIO()
        Image.new("RGB", (2, 2), "green").save(output, "PNG")
        self.bytes = output.getvalue()
        self.row = {
            "bucket_id": "doctor-photos",
            "name": self.name,
            "metadata": {"size": len(self.bytes), "mimetype": "image/png"},
            "sha256": sha256(self.bytes).hexdigest(),
        }

    def export(self, folder):
        file = Path(folder) / "doctor-photos" / self.name
        file.parent.mkdir(parents=True)
        file.write_bytes(self.bytes)
        self.source["doctor_photo_objects"] = [self.row]

    def test_external_reference_is_replaced_and_bytes_are_preserved(self):
        with TemporaryDirectory() as folder:
            self.export(folder)
            import_snapshot(self.source, folder, require_local_doctor_photos=True)
        clinic = Clinic.objects.get()
        self.assertEqual(str(clinic.doctor_id), self.doctor["profile_id"])
        self.assertEqual(bytes(DoctorPortrait.objects.get().content), self.bytes)
        self.assertTrue(clinic.photo_url.startswith(f"/doctor-portraits/{clinic.pk}"))
        self.assertEqual(self.client.get(clinic.photo_url).status_code, 403)
        self.client.force_login(Account.objects.get(role="patient"))
        self.assertEqual(self.client.get(clinic.photo_url).content, self.bytes)
        self.assertContains(self.client.get("/portal/doctors"), clinic.photo_url)

    def test_required_coverage_and_digest_failure_leave_target_empty(self):
        with self.assertRaisesRegex(ValueError, "missing from"):
            import_snapshot(self.source, require_local_doctor_photos=True)
        self.assertFalse(Account.objects.exists())
        with TemporaryDirectory() as folder:
            self.export(folder)
            self.row["sha256"] = "0" * 64
            with self.assertRaisesRegex(ValueError, "digest mismatch"):
                import_snapshot(self.source, folder, require_local_doctor_photos=True)
        self.assertFalse(Account.objects.exists())
        self.assertFalse(DoctorPortrait.objects.exists())

    def test_medical_center_visibility_respects_center_and_doctor_status(self):
        center = Account.objects.create_user("synthetic-center", role="medical_center")
        clinician = Account.objects.create_user("synthetic-center-doctor", role="center_doctor")
        patient = Account.objects.create_user("synthetic-patient")
        clinic = Clinic.objects.create(doctor=clinician, center=center, daily_limit=3)
        DoctorPortrait.objects.create(clinic=clinic, content=self.bytes, mime="image/png")
        url = f"/doctor-portraits/{clinic.pk}"
        self.client.force_login(patient)
        self.assertEqual(self.client.get(url).content, self.bytes)
        for account in (center, clinician):
            account.is_active = False
            account.save(update_fields=["is_active"])
            self.assertEqual(self.client.get(url).status_code, 404)
            account.is_active = True
            account.save(update_fields=["is_active"])
