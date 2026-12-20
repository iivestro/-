from io import BytesIO
from unittest.mock import patch

from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from PIL import Image
from rest_framework.test import APIClient

from .medical_files import MedicalScannerUnavailable
from .models import Account, Complaint


class ComplaintTests(TestCase):
    def setUp(self):
        cache.clear()
        self.patient = Account.objects.create_user("complaint-patient", full_name="مراجع تجريبي")
        self.other = Account.objects.create_user("complaint-other")
        self.admin = Account.objects.create_user("complaint-admin", role="admin")
        self.doctor = Account.objects.create_user("complaint-doctor", role="doctor")
        self.api = APIClient()

    def test_patient_submission_and_private_image(self):
        path = "/v2/complaints"
        self.api.force_authenticate(self.doctor)
        self.assertEqual(self.api.post(path, {"kind": "problem", "body": "fixture"}, format="json").status_code, 403)
        self.api.force_authenticate(self.patient)
        self.assertEqual(self.api.post(path, {"kind": "problem", "body": "text"}, format="json").status_code, 201)
        buffer = BytesIO()
        Image.new("RGB", (2, 2), "blue").save(buffer, "PNG")
        content = buffer.getvalue()
        def submit(raw):
            return self.api.post(path, {"kind": "complaint", "body": "test image",
                                 "image": SimpleUploadedFile("fixture.png", raw, "image/png")}, format="multipart")
        with patch("native.chat_images.scan", side_effect=MedicalScannerUnavailable()):
            self.assertEqual(submit(content).status_code, 503)
        self.assertEqual(submit(b"invalid").status_code, 400)
        result = submit(content)
        self.assertEqual(result.status_code, 201)
        image_url = f"/portal/admin/complaints/{result.data['id']}/image"
        self.client.force_login(self.other)
        self.assertEqual(self.client.get(image_url).status_code, 403)
        self.api.force_authenticate(self.other)
        self.assertEqual(self.api.get(path).data["results"], [])
        self.client.force_login(self.admin)
        self.assertContains(self.client.get("/portal/admin/complaints"), "مراجع تجريبي")
        response = self.client.get(image_url)
        self.assertEqual(response.content, content)
        self.assertIn("no-store", response["Cache-Control"])
        self.assertEqual(Complaint.objects.count(), 2)
