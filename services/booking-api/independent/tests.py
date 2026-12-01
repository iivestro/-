import json
import tempfile
from pathlib import Path
from uuid import uuid4
from django.test import Client, TestCase, override_settings
from .models import Account, Report
from .storage import write_synthetic, object_path


class IndependentCoreTests(TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        override = override_settings(HADER_PRIVATE_ROOT=self.directory.name)
        override.enable()
        self.addCleanup(override.disable)
        self.patient = Account.objects.create_user(username="synthetic_patient", password="test-only-secret-1", approval_status="approved")
        self.other = Account.objects.create_user(username="synthetic_other", password="test-only-secret-2", approval_status="approved")
        self.doctor = Account.objects.create_user(username="synthetic_doctor", password="test-only-secret-3", role="doctor", approval_status="approved")
        self.content = b"%PDF-1.4 synthetic test only"
        self.record_id = uuid4()
        size, digest = write_synthetic(self.patient.pk, self.record_id, self.content)
        self.report = Report.objects.create(id=self.record_id, patient=self.patient, title="Synthetic",
                                            mime_type="application/pdf", size=size, sha256=digest)
        self.client = Client(enforce_csrf_checks=True)

    def sign_in(self, username="synthetic_patient", password="test-only-secret-1"):
        csrf = self.client.get("/v1/auth/csrf", secure=True).json()["csrfToken"]
        return self.client.post("/v1/auth/login", json.dumps({"username":username,"password":password}),
                                content_type="application/json", secure=True, HTTP_X_CSRFTOKEN=csrf,
                                HTTP_ORIGIN="https://testserver")

    def test_password_hash_and_login(self):
        self.assertNotEqual(self.patient.password, "test-only-secret-1")
        r = self.sign_in()
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["id"], str(self.patient.pk))
        cookie = r.cookies["hader_independent_session"]
        self.assertTrue(cookie["secure"])
        self.assertTrue(cookie["httponly"])
        self.assertEqual(cookie["samesite"], "Strict")
        self.assertEqual(self.client.get("/v1/auth/session", secure=True).status_code, 200)

    def test_login_requires_csrf(self):
        r = self.client.post("/v1/auth/login", '{"username":"synthetic_patient","password":"test-only-secret-1"}',
                             content_type="application/json", secure=True)
        self.assertEqual(r.status_code, 403)

    def test_wrong_password_and_suspended_account(self):
        self.assertEqual(self.sign_in(password="wrong").status_code, 401)
        self.patient.approval_status = "suspended"
        self.patient.save(update_fields=["approval_status"])
        self.assertEqual(self.sign_in().status_code, 401)

    def test_suspension_revokes_application_access(self):
        self.assertEqual(self.sign_in().status_code, 200)
        self.patient.approval_status = "suspended"
        self.patient.save(update_fields=["approval_status"])
        self.assertEqual(self.client.get("/v1/auth/session", secure=True).status_code, 401)

    def test_logout(self):
        self.sign_in()
        csrf = self.client.get("/v1/auth/csrf", secure=True).json()["csrfToken"]
        r = self.client.post("/v1/auth/logout", secure=True, HTTP_X_CSRFTOKEN=csrf, HTTP_ORIGIN="https://testserver")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(self.client.get("/v1/auth/session", secure=True).status_code, 401)

    def test_anonymous_and_other_patient_denied(self):
        path = "/v1/private/reports/" + str(self.record_id)
        self.assertEqual(self.client.get(path, secure=True).status_code, 401)
        self.sign_in("synthetic_other", "test-only-secret-2")
        self.assertEqual(self.client.get(path, secure=True).status_code, 404)
        self.assertEqual(self.client.get("/v1/private/reports", secure=True).json()["rows"], [])

    def test_unrelated_doctor_denied(self):
        self.sign_in("synthetic_doctor", "test-only-secret-3")
        self.assertEqual(self.client.get("/v1/private/reports/"+str(self.record_id), secure=True).status_code, 403)

    def test_owner_download_is_private_and_verified(self):
        self.sign_in()
        r = self.client.get("/v1/private/reports/"+str(self.record_id), secure=True)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(b"".join(r.streaming_content), self.content)
        # Django test client closes the streaming response after iteration.
        self.assertEqual(r["Cache-Control"], "no-store, private")
        self.assertIn("attachment",r["Content-Disposition"])
        rows = self.client.get("/v1/private/reports",secure=True).json()["rows"]
        self.assertEqual(len(rows),1)
        self.assertNotIn("sha256",rows[0])

    def test_corrupted_storage_fails_closed(self):
        self.sign_in()
        object_path(self.patient.pk,self.record_id).write_bytes(b"X"*len(self.content))
        self.assertEqual(self.client.get("/v1/private/reports/"+str(self.record_id),secure=True).status_code,503)

    def test_no_path_traversal_and_no_overwrite(self):
        with self.assertRaises(ValueError):
            object_path("../outside",self.record_id)
        with self.assertRaises(FileExistsError):
            write_synthetic(self.patient.pk,self.record_id,b"replacement")
