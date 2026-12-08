from datetime import date
from io import BytesIO
from unittest.mock import patch

from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client, TestCase
from PIL import Image

from .models import (
    Account,
    Appointment,
    Clinic,
    History,
    HomeDocument,
    HomeProvider,
    HomeRequest,
    Record,
)


class ClinicalPortalTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.patient = Account.objects.create_user("synthetic-chart-patient")
        cls.other = Account.objects.create_user("unrelated-patient")
        cls.doctor = Account.objects.create_user("synthetic-chart-doctor", role="doctor")
        cls.lab = Account.objects.create_user("synthetic-chart-lab", role="home_service_provider")
        clinic = Clinic.objects.create(doctor=cls.doctor, daily_limit=2)
        Appointment.objects.create(clinic=clinic, patient=cls.patient, requested_date=date.today())
        History.objects.create(
            patient=cls.patient,
            chronic_conditions="Synthetic patient history",
            current_complaints="Synthetic complaint",
        )
        cls.record = Record.objects.create(
            patient=cls.patient, title="Synthetic private record", file_name="chart.pdf"
        )
        cls.visit = HomeRequest.objects.create(
            patient=cls.patient,
            provider=HomeProvider.objects.create(account=cls.lab, kind="lab"),
            description="Synthetic lab visit",
        )

    def setUp(self):
        cache.clear()
        self.client = Client(enforce_csrf_checks=True)

    def test_clinician_follows_chart_link_and_patient_scope(self):
        chart = f"/portal/charts/{self.patient.pk}"
        self.client.force_login(self.doctor)
        self.assertContains(self.client.get("/portal/bookings"), chart)
        page = self.client.get(chart)
        self.assertContains(page, "Synthetic patient history")
        self.assertContains(
            page, f"/v2/clinical/patients/{self.patient.pk}/records/{self.record.pk}"
        )
        self.assertEqual(self.client.get(f"/portal/charts/{self.other.pk}").status_code, 404)
        self.client.force_login(self.other)
        self.assertEqual(self.client.get(chart).status_code, 404)

    @patch("native.home_files.storage")
    def test_patient_and_lab_upload_and_result_visibility(self, storage):
        path = f"/portal/home-files/{self.visit.pk}"
        output = BytesIO()
        Image.new("RGB", (3, 3), "green").save(output, "PNG")
        content = output.getvalue()
        written = {}
        storage.return_value.upload_fileobj.side_effect = lambda file, _, key: written.update(
            {key: file.read()}
        )

        def upload(account, name):
            self.client.force_login(account)
            self.client.get(path, secure=True)
            token = self.client.cookies["csrftoken"].value
            response = self.client.post(
                path,
                {
                    "file": SimpleUploadedFile(name, content, "image/png"),
                    "csrfmiddlewaretoken": token,
                },
                secure=True,
                HTTP_ORIGIN="https://testserver",
            )
            self.assertEqual(response.status_code, 302, response.content[:300])

        self.client.force_login(self.patient)
        self.assertContains(self.client.get("/portal/home-requests"), path)
        upload(self.patient, "prescription.png")
        prescription = HomeDocument.objects.get(kind="prescription")
        self.assertEqual(written[f"{self.patient.pk}/{prescription.pk}"], content)

        self.visit.status = "completed"
        self.visit.save(update_fields=["status"])
        upload(self.lab, "lab-result.png")
        self.assertContains(self.client.get(path), "lab-result.png")
        self.client.force_login(self.patient)
        self.assertNotContains(self.client.get(path), "lab-result.png")
        self.visit.status = "results_ready"
        self.visit.save(update_fields=["status"])
        self.assertContains(self.client.get(path), "lab-result.png")
        self.client.force_login(self.other)
        self.assertEqual(self.client.get(path).status_code, 404)
        self.assertEqual(HomeDocument.objects.count(), 2)

    @patch("native.home_files.storage")
    def test_storage_failure_is_private_503_and_upload_is_not_published(self, storage):
        from botocore.exceptions import EndpointConnectionError

        self.client.force_login(self.patient)
        path = f"/v2/home/requests/{self.visit.pk}/files"
        output = BytesIO()
        Image.new("RGB", (3, 3), "green").save(output, "PNG")
        content = output.getvalue()
        self.client.get("/v2/session", secure=True)
        token = self.client.cookies["csrftoken"].value
        storage.return_value.upload_fileobj.side_effect = EndpointConnectionError(
            endpoint_url="https://storage.invalid"
        )
        response = self.client.post(
            path,
            {"file": SimpleUploadedFile("prescription.png", content, "image/png")},
            secure=True,
            HTTP_X_CSRFTOKEN=token,
            HTTP_ORIGIN="https://testserver",
        )
        self.assertEqual(response.status_code, 503)
        self.assertFalse(HomeDocument.objects.filter(request=self.visit).exists())
        self.assertNotContains(response, "storage.invalid", status_code=503)
        row = HomeDocument.objects.create(
            request=self.visit,
            kind="prescription",
            name="fixture.png",
            mime="image/png",
            size=len(content),
        )
        storage.return_value.get_object.side_effect = EndpointConnectionError(
            endpoint_url="https://storage.invalid"
        )
        response = self.client.get(f"{path}/{row.pk}", secure=True)
        self.assertEqual(response.status_code, 503)
        self.assertIn("no-store", response["Cache-Control"])
        self.assertNotContains(response, "storage.invalid", status_code=503)
