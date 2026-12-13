from datetime import timedelta
from io import BytesIO
from os import getenv
from unittest import skipUnless
from unittest.mock import patch

from cryptography.fernet import Fernet
from django.contrib.auth.models import Permission
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import DatabaseError, connection, transaction
from django.test import TestCase, override_settings
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from PIL import Image
from rest_framework.test import APIClient

from .doctor_talk import REFERRAL
from .doctor_talk_terms import PATIENT_TEXT, terms_digest
from .medical_files import MedicalScannerUnavailable
from .models import (
    Account, CredentialReview, DoctorTalkCase, DoctorTalkConsent, DoctorTalkEvent,
    DoctorTalkMessage, DoctorTalkPolicy, DoctorTalkProvider, DoctorTalkRoom, DoctorTalkTerms,
)


API = "/v2/talk-to-doctor"
ADMIN = "/portal/admin/talk-to-doctor"


@override_settings(
    ALLOWED_HOSTS=["testserver"], HADER_TALK_TO_DOCTOR_STAGING=True,
    HADER_TALK_TO_DOCTOR_PRODUCTION=False, HADER_TALK_TO_DOCTOR_APPROVAL_REFERENCE="",
    HADER_TALK_TO_DOCTOR_KEYS=(Fernet.generate_key().decode(),), HADER_MOBILE_ADMIN_ONLY=True,
    MEDICAL_CLAMAV_HOST="clamav.invalid", HADER_LIMIT_REDIS_URL="",
    CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}},
)
class DoctorTalkTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.patient = Account.objects.create_user(username="talk-patient", role="patient")
        cls.other = Account.objects.create_user(username="talk-other", role="patient")
        cls.doctor = Account.objects.create_user(username="talk-doctor", role="doctor")
        cls.other_doctor = Account.objects.create_user(username="talk-doctor2", role="center_doctor")
        cls.admin = Account.objects.create_user(username="talk-admin", role="admin")
        for doctor in (cls.doctor, cls.other_doctor):
            CredentialReview.objects.create(provider=doctor, reviewer=cls.admin, authority="Test",
                                            reference="synthetic", expires=timezone.localdate(), verified=True)
            DoctorTalkProvider.objects.create(doctor=doctor, approved=True)
        DoctorTalkPolicy.objects.filter(pk=1).update(enabled=True)

    def setUp(self):
        self.patient_api = self.actor(self.patient)
        self.doctor_api = self.actor(self.doctor)
        self.admin_api = self.actor(self.admin)

    @staticmethod
    def actor(user):
        client = APIClient()
        client.force_login(user)
        return client

    def post(self, client, suffix="", data=None):
        return client.post(API + suffix, data or {}, format="json", secure=True)

    def status(self, client):
        result = client.get(API, secure=True)
        self.assertEqual(result.status_code, 200)
        self.assertIn("no-store", result["Cache-Control"])
        return result.json()

    def available(self, client=None):
        client = client or self.doctor_api
        terms = self.status(client)["terms"]
        data = {"available": True, **({"agreed": True, "proof": terms["proof"]} if terms else {})}
        self.assertEqual(self.post(client, "/availability", data).status_code, 204)

    def start(self):
        terms = self.status(self.patient_api)["terms"]
        response = self.post(self.patient_api, "/rooms", {"agreed": True, "proof": terms["proof"]})
        self.assertEqual(response.status_code, 201, response.content)
        return "/rooms/" + response.json()["id"]

    def open_room(self):
        self.available()
        route = self.start()
        self.assertEqual(self.post(self.doctor_api, route, {"action": "accept"}).status_code, 200)
        return route

    def test_requires_explicit_consent_for_both_roles_and_expiring_account_bound_proof(self):
        self.assertFalse(self.status(self.patient_api)["available"])
        self.assertEqual(self.post(self.doctor_api, "/availability", {"available": True}).status_code, 400)
        self.available()
        terms = self.status(self.patient_api)["terms"]
        self.assertEqual(terms["text"], PATIENT_TEXT)
        for data, code in [
            ({}, 400), ({"agreed": False, "proof": terms["proof"]}, 400),
            ({"agreed": "true", "proof": terms["proof"]}, 400), ({"agreed": True, "proof": "invalid"}, 409),
        ]:
            self.assertEqual(self.post(self.patient_api, "/rooms", data).status_code, code)
        other = self.actor(self.other)
        self.assertEqual(self.post(other, "/rooms", {"agreed": True, "proof": terms["proof"]}).status_code, 409)
        self.assertFalse(DoctorTalkRoom.objects.exists())
        self.assertFalse(DoctorTalkConsent.objects.filter(room__isnull=False).exists())
        self.assertEqual(DoctorTalkConsent.objects.filter(actor_id=self.doctor.pk, room=None).count(), 1)

    def test_stale_terms_and_unavailable_doctor_reject_start(self):
        self.available()
        proof = self.status(self.patient_api)["terms"]["proof"]
        self.assertEqual(self.post(self.doctor_api, "/availability", {"available": False}).status_code, 204)
        self.assertEqual(self.post(self.patient_api, "/rooms", {"agreed": True, "proof": proof}).status_code, 409)
        self.available()
        self.admin.user_permissions.add(Permission.objects.get(codename="review_governancecase"))
        response = self.admin_api.post(ADMIN, {"action": "terms", "audience": "patient", "version": "2",
                                             "title": "إقرار محدّث", "text": PATIENT_TEXT}, secure=True)
        self.assertEqual(response.status_code, 302)
        self.assertEqual(self.post(self.patient_api, "/rooms", {"agreed": True, "proof": proof}).status_code, 409)
        self.assertEqual(self.status(self.patient_api)["terms"]["version"], "2")
        self.assertTrue(self.start())

    def test_pending_request_start_referral_and_private_close(self):
        self.available()
        route = self.start()
        self.assertFalse(self.status(self.doctor_api)["room"]["started"])
        self.assertEqual(self.post(self.patient_api, route + "/messages", {"text": "فحص"}).status_code, 404)
        self.assertEqual(self.post(self.patient_api, route, {"action": "accept"}).status_code, 403)
        self.assertEqual(self.post(self.doctor_api, route, {"action": "accept"}).status_code, 200)
        self.assertEqual(self.post(self.doctor_api, route, {"action": "refer"}).status_code, 200)
        self.assertEqual(self.post(self.patient_api, route + "/messages", {"text": "نص تجريبي طبي"}).status_code, 201)
        feed = self.patient_api.get(API + route + "/messages", secure=True).json()
        self.assertEqual([row["text"] for row in feed["items"]], [REFERRAL, "نص تجريبي طبي"])
        self.assertNotIn("نص تجريبي طبي".encode(), bytes(DoctorTalkMessage.objects.last().ciphertext))
        self.assertEqual(self.post(self.patient_api, route, {"action": "close"}).status_code, 204)
        for client in (self.patient_api, self.doctor_api):
            self.assertIsNone(self.status(client)["room"])
            self.assertEqual(client.get(API + route + "/messages", secure=True).status_code, 404)
        consent = DoctorTalkConsent.objects.select_related("room", "terms").get(actor_id=self.patient.pk)
        self.assertEqual(consent.room.doctor_id, self.doctor.pk)
        self.assertEqual(consent.terms.digest, terms_digest(consent.terms.title, consent.terms.text))
        self.assertLessEqual(consent.accepted_at, consent.room.started_at)
        self.assertLessEqual(consent.room.started_at, consent.room.ended_at)

    def test_medical_image_scanner_binary_encryption_and_authorization(self):
        route = self.open_room()
        buffer = BytesIO()
        Image.new("RGB", (4, 4), "green").save(buffer, "PNG")
        content = buffer.getvalue()

        def upload():
            file = SimpleUploadedFile("synthetic.png", content, content_type="image/png")
            return self.patient_api.post(API + route + "/messages", {"image": file}, secure=True)

        with patch("native.chat_images.scan", side_effect=MedicalScannerUnavailable):
            self.assertEqual(upload().status_code, 503)
        self.assertFalse(DoctorTalkMessage.objects.exists())
        with patch("native.chat_images.scan") as scan:
            self.assertEqual(upload().status_code, 201)
            scan.assert_called_once_with(content)
        image = DoctorTalkMessage.objects.get()
        self.assertNotIn(content, bytes(image.ciphertext))
        image_route = API + route + "/images/" + str(image.pk)
        response = self.doctor_api.get(image_route, secure=True)
        self.assertEqual(response.content, content)
        self.assertEqual(response["Content-Type"], "application/octet-stream")
        self.assertIn("no-store", response["Cache-Control"])
        for outsider in (self.other, self.other_doctor, self.admin):
            client = self.actor(outsider)
            expected = 403 if outsider == self.admin else 404
            self.assertEqual(client.get(image_route, secure=True).status_code, expected)
            self.assertEqual(client.get(API + route + "/messages", secure=True).status_code, expected)
        self.assertEqual(self.post(self.doctor_api, route, {"action": "close"}).status_code, 204)
        self.assertEqual(self.patient_api.get(image_route, secure=True).status_code, 404)

    def test_admin_suspend_disable_and_preserve_legal_hold(self):
        route = self.open_room()
        room_id = route.rsplit("/", 1)[-1]
        self.assertEqual(self.patient_api.get(ADMIN, secure=True).status_code, 403)
        self.assertEqual(self.admin_api.get(ADMIN, secure=True).status_code, 200)
        self.assertEqual(self.admin_api.get(ADMIN + "?tab=consents", secure=True).status_code, 403)
        self.assertEqual(self.admin_api.post(ADMIN, {"action": "case", "room": room_id, "kind": "complaint",
                                                   "reference": "synthetic-review"}, secure=True).status_code, 302)
        case = DoctorTalkCase.objects.get()
        self.assertIsNone(case.resolved_at)
        self.assertEqual(self.admin_api.post(ADMIN, {"action": "release", "case": case.pk,
                                                   "reference": "decision-1"}, secure=True).status_code, 403)
        self.assertEqual(self.admin_api.post(ADMIN, {"action": "provider", "doctor": self.doctor.pk,
                                                   "approved": "0"}, secure=True).status_code, 302)
        self.assertIsNone(self.status(self.patient_api)["room"])
        self.assertIsNotNone(DoctorTalkRoom.objects.get(pk=room_id).ended_at)
        self.available(self.actor(self.other_doctor))
        next_room = self.start()
        self.assertEqual(self.admin_api.post(ADMIN, {"action": "switch", "enabled": "0"}, secure=True).status_code, 302)
        self.assertFalse(self.status(self.patient_api)["enabled"])
        self.assertEqual(self.post(self.patient_api, next_room, {"action": "close"}).status_code, 503)
        case.refresh_from_db()
        self.assertIsNone(case.resolved_at)
        self.assertTrue(DoctorTalkEvent.objects.filter(action="service_disabled").exists())

    def test_production_gate_and_cleartext_fail_closed(self):
        self.assertFalse(self.patient_api.get(API).json()["enabled"])
        with override_settings(HADER_TALK_TO_DOCTOR_STAGING=False):
            self.assertFalse(self.status(self.patient_api)["enabled"])
            self.assertEqual(self.post(self.patient_api, "/rooms").status_code, 503)
            self.assertEqual(self.admin_api.post(ADMIN, {"action": "switch", "enabled": "1"}, secure=True).status_code, 409)

    @override_settings(HADER_TALK_TO_DOCTOR_STAGING=False, HADER_TALK_TO_DOCTOR_PRODUCTION=True)
    def test_production_activation_requires_reference_and_secure_configuration(self):
        self.assertFalse(self.status(self.patient_api)["enabled"])
        with override_settings(HADER_TALK_TO_DOCTOR_APPROVAL_REFERENCE="synthetic-approval"):
            DoctorTalkPolicy.objects.filter(pk=1).update(enabled=False)
            self.assertFalse(self.status(self.patient_api)["enabled"])
            self.assertEqual(self.admin_api.post(ADMIN, {"action": "switch", "enabled": "1"}, secure=True).status_code, 302)
            self.assertTrue(self.status(self.patient_api)["enabled"])
            self.assertFalse(self.patient_api.get(API).json()["enabled"])
            with override_settings(HADER_TALK_TO_DOCTOR_KEYS=()):
                self.assertFalse(self.status(self.patient_api)["enabled"])
            with override_settings(MEDICAL_CLAMAV_HOST=""):
                self.assertFalse(self.status(self.patient_api)["enabled"])

    def test_session_csrf_for_write_and_anonymous_denial(self):
        client = APIClient(enforce_csrf_checks=True)
        self.assertEqual(client.get(API, secure=True).status_code, 403)
        client.force_login(self.patient)
        self.assertEqual(self.post(client, "/rooms").status_code, 403)

    def test_postgres_protects_evidence_and_admin_can_only_view_with_permission(self):
        route = self.open_room()
        evidence = DoctorTalkConsent.objects.get(actor_id=self.patient.pk)
        room = evidence.room
        for operation in (
            lambda: DoctorTalkConsent.objects.filter(pk=evidence.pk).update(actor_id=self.other.pk),
            lambda: DoctorTalkTerms.objects.filter(pk=evidence.terms_id).update(text="changed"),
            lambda: DoctorTalkEvent.objects.all().delete(),
            lambda: DoctorTalkRoom.objects.filter(pk=room.pk).update(patient_id=self.other.pk),
        ):
            with self.assertRaises(DatabaseError), transaction.atomic():
                operation()
        self.admin.user_permissions.add(Permission.objects.get(codename="review_doctortalkconsent"))
        result = self.admin_api.get(ADMIN + "?tab=consents", secure=True)
        self.assertContains(result, room.pk)
        self.assertContains(result, evidence.terms.digest)
        self.assertEqual(self.patient_api.get(API + route + "/messages", secure=True).status_code, 200)

    def test_message_pagination_and_bounded_database_queries(self):
        route = self.open_room()
        for _ in range(51):
            self.assertEqual(self.post(self.doctor_api, route + "/messages", {"text": "اختبار"}).status_code, 201)
        with CaptureQueriesContext(connection) as queries:
            latest = self.patient_api.get(API + route + "/messages", secure=True).json()
        self.assertLessEqual(len(queries), 8)
        self.assertEqual(len(latest["items"]), 50)
        older = self.patient_api.get(API + route + "/messages?before=" + latest["before"], secure=True).json()
        self.assertEqual(len(older["items"]), 1)
        self.assertIsNone(older["before"])

    def test_revoking_account_cannot_reopen_old_room(self):
        route = self.open_room()
        self.doctor.set_portal_access(False)
        self.assertIsNone(self.status(self.patient_api)["room"])
        self.doctor.set_portal_access(True)
        self.assertEqual(self.patient_api.get(API + route + "/messages", secure=True).status_code, 404)
        self.doctor_api = self.actor(self.doctor)
        self.available()
        self.assertNotEqual(self.start(), route)

    @skipUnless(getenv("HADER_TEST_TALK_CLAMAV") == "1", "Real scanner requires disposable Compose")
    @override_settings(MEDICAL_CLAMAV_HOST="scanner")
    def test_live_scanner_accepts_image_and_rejects_eicar(self):
        route = self.open_room()
        png = BytesIO()
        Image.new("RGB", (4, 4), "green").save(png, "PNG")
        eicar = b"X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"
        for data, code in ((eicar, 400), (png.getvalue(), 201)):
            image = SimpleUploadedFile("synthetic.png", data, content_type="image/png")
            result = self.patient_api.post(API + route + "/messages", {"image": image}, secure=True)
            self.assertEqual(result.status_code, code, result.content)
            if code == 400:
                self.assertEqual(result.json(), {"image": ["Medical file rejected by the scanner."]})
        self.assertEqual(DoctorTalkMessage.objects.count(), 1)
