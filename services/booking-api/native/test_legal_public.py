from pathlib import Path
from tempfile import TemporaryDirectory

from django.test import Client, SimpleTestCase, override_settings


@override_settings(HADER_MOBILE_ADMIN_ONLY=True, HADER_NATIVE_ONBOARDING_ONLY=True)
class LegalDocumentTests(SimpleTestCase):
    def test_public_documents_are_accessible_and_escaped(self):
        with TemporaryDirectory() as directory, override_settings(HADER_LEGAL_DOCUMENT_DIR=directory):
            client = Client(REMOTE_ADDR="192.0.2.221")
            for kind in ("privacy", "terms", "support"):
                Path(directory, kind + ".txt").write_text("وثيقة معتمدة للاختبار\n<script>alert(1)</script>", encoding="utf-8")
                response = client.get("/legal/" + kind, secure=True)
                self.assertContains(response, "وثيقة معتمدة للاختبار")
                api = client.get("/v2/legal/document/" + kind, secure=True)
                self.assertEqual(api.status_code, 200)
                self.assertIn("وثيقة معتمدة للاختبار", api.json()["body"])
                self.assertContains(response, "&lt;script&gt;")
                self.assertNotContains(response, "<script>")
                self.assertIn("default-src 'none'", response["Content-Security-Policy"])
                self.assertIn("no-store", response["Cache-Control"])
            self.assertEqual(client.get("/legal/unknown", secure=True).status_code, 404)
            self.assertEqual(client.get("/v2/legal/document/unknown", secure=True).status_code, 404)
            self.assertEqual(client.post("/legal/privacy", secure=True).status_code, 405)

    @override_settings(HADER_LEGAL_DOCUMENT_DIR="")
    def test_unconfigured_documents_are_not_published(self):
        self.assertEqual(self.client.get("/legal/privacy", secure=True).status_code, 404)

    def test_missing_empty_and_invalid_documents_are_not_published(self):
        with TemporaryDirectory() as directory, override_settings(HADER_LEGAL_DOCUMENT_DIR=directory):
            self.assertEqual(self.client.get("/legal/privacy", secure=True).status_code, 404)
            path = Path(directory, "privacy.txt")
            for content in (b" ", b"\xff", b"x" * (128 * 1024 + 1)):
                path.write_bytes(content)
                self.assertEqual(self.client.get("/legal/privacy", secure=True).status_code, 404)
