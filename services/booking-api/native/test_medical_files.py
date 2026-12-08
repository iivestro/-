from io import BytesIO
import struct
from unittest.mock import patch

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from botocore.exceptions import EndpointConnectionError
from PIL import Image

from .models import Account, HomeDocument, HomeProvider, HomeRequest, Record
from .test_documents_fixture import sample_pdf


class MedicalFilesTests(TestCase):
    def setUp(self):
        self.patient = Account.objects.create_user("file-patient")
        lab = Account.objects.create_user("file-lab", role="home_service_provider")
        self.visit = HomeRequest.objects.create(
            patient=self.patient,
            provider=HomeProvider.objects.create(account=lab, kind="lab"),
            description="Synthetic",
        )
        self.client.force_login(self.patient)

    def upload(self, path, content, mime="application/pdf"):
        return self.client.post(
            path, {"title": "Synthetic", "file": SimpleUploadedFile("fixture.pdf", content, mime)}
        )

    @patch("native.views.storage")
    @patch("native.home_files.storage")
    def test_rejects_false_type_and_broken_pdf_before_storage(self, home_storage, record_storage):
        for path in ("/v2/medical/records", f"/v2/home/requests/{self.visit.pk}/files"):
            self.assertEqual(self.upload(path, b"plain text").status_code, 400)
            self.assertEqual(self.upload(path, b"%PDF-1.4\ninvalid\n%%EOF").status_code, 400)
        home_storage.assert_not_called()
        record_storage.assert_not_called()
        self.assertFalse(Record.objects.exists())
        self.assertFalse(HomeDocument.objects.exists())

    @patch("native.views.storage")
    @patch("native.home_files.storage")
    def test_valid_files_have_detected_mime_and_unchanged_bytes(self, home_storage, record_storage):
        pdf = sample_pdf(padding=65536)

        def stored(*, Bucket, Key, Body, ContentLength):
            self.assertEqual(ContentLength, len(pdf))
            self.assertEqual(Body.read(), pdf)
            self.assertTrue(Key.startswith(f"{self.patient.pk}/"))

        record_storage.return_value.put_object.side_effect = stored
        self.assertEqual(
            self.upload("/v2/medical/records", pdf, "application/octet-stream").status_code, 201
        )
        self.assertEqual(Record.objects.get().mime_type, "application/pdf")
        raw = BytesIO()
        Image.new("RGB", (2, 2), "green").save(raw, "PNG")
        content = raw.getvalue()
        home_storage.return_value.upload_fileobj.side_effect = lambda file, *_: self.assertEqual(
            file.read(), content
        )
        self.assertEqual(
            self.upload(f"/v2/home/requests/{self.visit.pk}/files", content).status_code, 201
        )
        self.assertEqual(HomeDocument.objects.get().mime, "image/png")

    @patch("native.views.storage")
    def test_failed_record_put_does_not_publish_metadata(self, storage):
        storage.return_value.put_object.side_effect = EndpointConnectionError(
            endpoint_url="http://storage.invalid"
        )
        self.assertEqual(self.upload("/v2/medical/records", sample_pdf()).status_code, 503)
        self.assertFalse(Record.objects.exists())

    @override_settings(MEDICAL_CLAMAV_HOST="scanner", MEDICAL_CLAMAV_PORT=3310)
    @patch("native.views.storage")
    @patch("native.medical_files.socket.create_connection")
    def test_scanner_must_give_a_complete_clean_verdict(self, socket, storage):
        stream = socket.return_value.__enter__.return_value
        content = sample_pdf()
        path = "/v2/medical/records"
        stream.recv.side_effect = [b"stream: Test", b" FOUND\x00", b"stream: OK", b""]
        self.assertEqual(self.upload(path, content).status_code, 400)
        self.assertEqual(self.upload(path, content).status_code, 503)
        storage.assert_not_called()
        stream.recv.side_effect = None
        stream.recv.return_value = b"stream: OK\x00"
        self.assertEqual(self.upload(path, content).status_code, 201)
        self.assertEqual(stream.sendall.call_args_list[-2].args, (b"zINSTREAM\x00",))
        self.assertEqual(
            stream.sendall.call_args_list[-1].args,
            (struct.pack("!I", len(content)) + content + struct.pack("!I", 0),),
        )
        self.assertEqual(Record.objects.count(), 1)
