import os
from datetime import timedelta
from hashlib import sha256
from io import BytesIO, StringIO
from unittest.mock import patch

from cryptography.fernet import Fernet
from django.contrib.auth.models import Permission
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.core.management.base import CommandError
from django.db import IntegrityError, transaction
from django.test import Client, TestCase, override_settings
from django.utils import timezone
from PIL import Image
from rest_framework.test import APIClient

from .doctor_chat_policy import PATIENT_TERMS, REFERRAL
from .doctor_chat_services import control
from .medical_files import MedicalScannerUnavailable
from .models import (
    Account,
    CredentialReview,
    DoctorChatAudit,
    DoctorChatConsent,
    DoctorChatHold,
    DoctorChatMessage,
    DoctorChatPolicy,
    DoctorChatProvider,
    DoctorThread,
    GovernanceCase,
)

BASE = "/v2/doctor-chat"
ADMIN = "/portal/admin/doctor-chat"
KEY = Fernet.generate_key()


def consent(policy):
    return {"accepted": True, "version": policy.version, "digest": policy.digest}


def png():
    output = BytesIO()
    Image.new("RGB", (1, 1)).save(output, "PNG")
    return output.getvalue()


@override_settings(
    HADER_DOCTOR_CHAT_ALLOWED=True,
    HADER_DOCTOR_CHAT_KEYS=(KEY,),
    MEDICAL_CLAMAV_HOST=os.getenv("HADER_TEST_CHAT_SCANNER", "scanner.invalid"),
    MEDICAL_CLAMAV_PORT=int(os.getenv("HADER_TEST_CHAT_SCANNER_PORT", "3310")),
)
class DoctorChatTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.patient = Account.objects.create_user("chat-patient", role="patient")
        cls.other = Account.objects.create_user("chat-other", role="patient")
        cls.doctor = Account.objects.create_user("chat-doctor", role="doctor")
        cls.second = Account.objects.create_user("chat-second", role="center_doctor")
        cls.admin = Account.objects.create_user("chat-admin", role="admin")
        cls.admin.user_permissions.add(Permission.objects.get(codename="manage_doctor_chat"))
        today = timezone.localdate()
        for doctor in (cls.doctor, cls.second):
            CredentialReview.objects.create(
                provider=doctor,
                reviewer=cls.admin,
                authority="Synthetic",
                reference="test",
                verified=True,
                expires=today,
            )
            DoctorChatProvider.objects.create(account=doctor, approved=True)
        cls.config = control()

    def setUp(self):
        self.patient_api, self.other_api, self.doctor_api, self.second_api = (
            APIClient() for _ in range(4)
        )
        for client, user in (
            (self.patient_api, self.patient),
            (self.other_api, self.other),
            (self.doctor_api, self.doctor),
            (self.second_api, self.second),
        ):
            client.force_login(user)
        self.admin_client = Client()
        self.admin_client.force_login(self.admin)

    def post(self, client, path, payload, status):
        response = client.post(f"{BASE}/{path}", payload, format="json", secure=True)
        self.assertEqual(response.status_code, status, getattr(response, "data", {}))
        return response

    def enable(self):
        self.assertEqual(
            self.admin_client.post(
                ADMIN, {"action": "switch", "enabled": "on"}, secure=True
            ).status_code,
            302,
        )

    def available(self):
        self.post(self.doctor_api, "professional-consent", consent(self.config.doctor_policy), 204)
        self.post(self.doctor_api, "availability", {"available": True}, 204)

    def pending(self):
        self.enable()
        self.available()
        return self.post(
            self.patient_api, "start", consent(self.config.patient_policy), 201
        ).json()["id"]

    def start(self):
        key = self.pending()
        self.post(self.doctor_api, f"{key}/accept", {}, 200)
        return key

    def test_disabled_and_non_tls_fail_closed(self):
        self.assertEqual(self.patient_api.get(BASE, secure=True).status_code, 404)
        self.enable()
        self.assertEqual(self.patient_api.get(BASE).status_code, 404)
        with override_settings(HADER_DOCTOR_CHAT_ALLOWED=False):
            self.assertEqual(self.patient_api.get(BASE, secure=True).status_code, 404)
            self.assertEqual(
                self.admin_client.post(
                    ADMIN, {"action": "switch", "enabled": "on"}, secure=True
                ).status_code,
                409,
            )
        with override_settings(HADER_DOCTOR_CHAT_KEYS=()):
            self.assertEqual(self.patient_api.get(BASE, secure=True).status_code, 404)

    def test_consent_refusal_stale_snapshot_unavailable_and_unlicensed_doctor(self):
        self.enable()
        policy = consent(self.config.patient_policy)
        self.post(self.patient_api, "start", policy, 409)
        self.post(self.doctor_api, "availability", {"available": True}, 403)
        self.available()
        for payload in ({}, {**policy, "accepted": False}, {**policy, "accepted": "true"}):
            self.post(self.patient_api, "start", payload, 400)
        self.post(self.patient_api, "start", {**policy, "version": 2}, 409)
        CredentialReview.objects.create(
            provider=self.doctor,
            reviewer=self.admin,
            authority="Synthetic",
            reference="revoked",
            verified=False,
            expires=timezone.localdate(),
        )
        self.post(self.patient_api, "start", policy, 409)
        self.assertFalse(DoctorChatConsent.objects.filter(thread__isnull=False).exists())

    def test_csrf_on_api_and_console(self):
        self.enable()
        client = APIClient(enforce_csrf_checks=True)
        client.force_login(self.patient)
        self.post(client, "start", consent(self.config.patient_policy), 403)
        client.force_login(self.admin)
        self.assertEqual(client.post(ADMIN, {"action": "switch"}, secure=True).status_code, 403)

    def test_pending_accept_encryption_end_and_evidence(self):
        key = self.pending()
        response = self.post(self.patient_api, "start", consent(self.config.patient_policy), 200)
        self.assertEqual(response.json()["id"], key)
        self.post(self.other_api, "start", consent(self.config.patient_policy), 409)
        self.post(self.patient_api, f"{key}/messages", {"body": "نص طبي تجريبي"}, 409)
        self.post(self.second_api, f"{key}/accept", {}, 404)
        self.post(self.patient_api, f"{key}/accept", {}, 403)
        self.post(self.doctor_api, f"{key}/accept", {}, 200)
        self.post(self.patient_api, f"{key}/messages", {"body": "نص طبي تجريبي"}, 201)
        self.post(self.doctor_api, f"{key}/messages", {"refer": True}, 201)
        path = f"{BASE}/{key}/messages"
        for client in (self.other_api, self.second_api):
            self.assertEqual(client.get(path, secure=True).status_code, 404)
        self.assertEqual(self.admin_client.get(path, secure=True).status_code, 403)
        response = self.patient_api.get(path, secure=True)
        self.assertIn("no-store", response["Cache-Control"])
        self.assertEqual(
            [row["body"] for row in response.json()["messages"]], ["نص طبي تجريبي", REFERRAL]
        )
        stored = DoctorChatMessage.objects.filter(thread_id=key).order_by("pk").first()
        self.assertEqual(Fernet(KEY).decrypt(bytes(stored.content)).decode(), "نص طبي تجريبي")
        self.post(self.doctor_api, f"{key}/end", {}, 204)
        for client in (self.doctor_api, self.patient_api):
            self.assertEqual(client.get(path, secure=True).status_code, 404)
            self.assertIsNone(client.get(BASE, secure=True).json()["thread"])
        receipt = DoctorChatConsent.objects.select_related("policy", "thread").get(thread_id=key)
        self.assertEqual(receipt.thread.patient, self.patient.pk)
        self.assertEqual(receipt.thread.doctor, self.doctor.pk)
        self.assertEqual(receipt.policy.body, PATIENT_TERMS)
        self.assertEqual(receipt.policy.digest, sha256(PATIENT_TERMS.encode()).hexdigest())
        self.assertLessEqual(receipt.accepted_at, receipt.thread.started_at)
        self.assertLessEqual(receipt.thread.started_at, receipt.thread.ended_at)
        for query, data in (
            (DoctorChatConsent.objects.filter(pk=receipt.pk), {"account": self.other.pk}),
            (DoctorChatPolicy.objects.filter(pk=receipt.policy_id), {"body": "replacement"}),
            (DoctorThread.objects.filter(pk=key), {"ended_at": None}),
            (DoctorChatAudit.objects.filter(action="patient_consent"), {"action": "replacement"}),
        ):
            with self.assertRaises(IntegrityError), transaction.atomic():
                query.update(**data)
        with self.assertRaises(IntegrityError), transaction.atomic():
            receipt.delete()
        console = self.admin_client.get(ADMIN, secure=True)
        self.assertContains(console, receipt.policy.digest)
        self.assertNotContains(console, "نص طبي تجريبي")

    def upload(self, key, payload):
        return self.patient_api.post(
            f"{BASE}/{key}/messages",
            {"image": SimpleUploadedFile("image.png", payload)},
            secure=True,
        )

    def test_private_image_delivery_and_scanner_outage(self):
        key = self.start()
        data = png()
        with patch("native.chat_images.scan") as scan:
            self.assertEqual(self.upload(key, data).status_code, 201)
            scan.assert_called_once_with(data)
        row = DoctorChatMessage.objects.get(thread_id=key)
        self.assertNotEqual(bytes(row.content), data)
        path = f"{BASE}/{key}/images/{row.pk}"
        self.assertEqual(self.second_api.get(path, secure=True).status_code, 404)
        self.assertEqual(self.other_api.get(path, secure=True).status_code, 404)
        response = self.doctor_api.get(path, secure=True)
        self.assertEqual(response.content, data)
        self.assertEqual(response["Content-Type"], "application/octet-stream")
        with patch("native.chat_images.scan", side_effect=MedicalScannerUnavailable):
            self.assertEqual(self.upload(key, data).status_code, 503)
        self.assertEqual(DoctorChatMessage.objects.filter(thread_id=key).count(), 1)
        self.post(self.patient_api, f"{key}/end", {}, 204)
        self.assertEqual(self.doctor_api.get(path, secure=True).status_code, 404)

    def test_live_clamav_when_available(self):
        if not os.getenv("HADER_TEST_CHAT_SCANNER"):
            self.skipTest("Optional integration test requires a real scanner")
        key = self.start()
        sample = b"X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"
        rejected = self.upload(key, sample)
        self.assertEqual(rejected.status_code, 400)
        self.assertIn("rejected by the scanner", str(rejected.data))
        self.assertEqual(self.upload(key, png()).status_code, 201)
        self.assertEqual(DoctorChatMessage.objects.filter(thread_id=key).count(), 1)

    def test_admin_suspension_and_shutdown_close_active_threads(self):
        key = self.start()
        admin = self.admin_client
        self.assertEqual(
            admin.post(
                ADMIN, {"action": "provider", "doctor": self.doctor.pk}, secure=True
            ).status_code,
            302,
        )
        self.assertEqual(self.doctor_api.get(BASE, secure=True).status_code, 404)
        self.assertIsNotNone(DoctorThread.objects.get(pk=key).ended_at)
        response = admin.post(
            ADMIN, {"action": "provider", "doctor": self.doctor.pk, "approved": "on"}, secure=True
        )
        self.assertEqual(response.status_code, 302)
        self.available()
        key = self.post(self.patient_api, "start", consent(self.config.patient_policy), 201).json()[
            "id"
        ]
        self.assertEqual(admin.post(ADMIN, {"action": "switch"}, secure=True).status_code, 302)
        self.assertEqual(self.patient_api.get(BASE, secure=True).status_code, 404)
        self.assertIsNotNone(DoctorThread.objects.get(pk=key).ended_at)
        self.assertTrue(
            DoctorChatAudit.objects.filter(action="service_disabled", actor=self.admin.pk).exists()
        )

    def test_publish_rotates_terms_without_changing_previous_evidence(self):
        key = self.start()
        data = {"action": "policy", "audience": "patient", "body": "إقرار جديد للاختبار."}
        self.assertEqual(self.admin_client.post(ADMIN, data, secure=True).status_code, 302)
        self.available()
        self.post(self.patient_api, "start", consent(self.config.patient_policy), 409)
        self.assertIsNotNone(DoctorThread.objects.get(pk=key).ended_at)
        self.assertEqual(DoctorChatConsent.objects.get(thread_id=key).policy.body, PATIENT_TERMS)
        self.post(self.patient_api, "start", consent(control().patient_policy), 201)

    def test_retention_requires_approval_and_respects_holds(self):
        key = self.start()
        self.post(self.patient_api, f"{key}/messages", {"body": "احتفاظ تجريبي"}, 201)
        self.post(self.patient_api, f"{key}/end", {}, 204)
        config = control()
        with self.assertRaises(CommandError):
            call_command("purge_doctor_chat", apply=True)
        config.retention_days, config.retention_reference = 1, "TEST-RETENTION"
        config.save(update_fields=["retention_days", "retention_reference"])
        case = GovernanceCase.objects.create(kind=GovernanceCase.Kind.DISCLOSURE)
        self.assertEqual(
            self.admin_client.post(
                ADMIN, {"action": "hold", "thread": key, "case": case.pk}, secure=True
            ).status_code,
            302,
        )
        self.assertTrue(DoctorChatHold.objects.filter(thread_id=key, released_at=None).exists())
        with override_settings(HADER_DOCTOR_CHAT_RETENTION_APPROVAL="TEST-RETENTION"):
            future = timezone.now() + timedelta(days=2)
            with patch(
                "native.management.commands.purge_doctor_chat.timezone.now", return_value=future
            ):
                call_command("purge_doctor_chat", apply=True, stdout=StringIO())
                self.assertTrue(DoctorChatMessage.objects.filter(thread_id=key).exists())
                data = {"action": "release", "thread": key, "case": case.pk}
                self.assertEqual(self.admin_client.post(ADMIN, data, secure=True).status_code, 403)
                self.admin.user_permissions.add(
                    Permission.objects.get(codename="review_governancecase")
                )
                self.assertEqual(self.admin_client.post(ADMIN, data, secure=True).status_code, 409)
                case.state = GovernanceCase.State.CLOSED
                case.save(update_fields=["state"])
                self.assertEqual(self.admin_client.post(ADMIN, data, secure=True).status_code, 302)
                call_command("purge_doctor_chat", stdout=StringIO())
                self.assertTrue(DoctorChatMessage.objects.filter(thread_id=key).exists())
                call_command("purge_doctor_chat", apply=True, stdout=StringIO())
                self.assertFalse(DoctorChatMessage.objects.filter(thread_id=key).exists())
                self.assertTrue(DoctorChatConsent.objects.filter(thread_id=key).exists())
