import json
import os
from datetime import timedelta
from pathlib import Path
from secrets import token_urlsafe
from tempfile import TemporaryDirectory
from unittest.mock import patch

from django.core.management import call_command, CommandError
from django.test import Client, TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from .authentication import PortalBackend
from .directory import available

from .models import Account, CredentialReview, Incident, PrivacyFollowup, VerifiedErasure


@override_settings(HADER_MOBILE_ADMIN_ONLY=True, HADER_NATIVE_ONBOARDING_ONLY=True)
class ComplianceTests(TestCase):
    console = "/portal/admin/compliance"
    public = "/legal/delete"

    def setUp(self):
        self.admin = Account.objects.create_user("staff-review", role="admin")
        self.password = token_urlsafe(32)
        self.patient = Account.objects.create_user("+9647800000123", password=self.password)
        self.client = Client(REMOTE_ADDR="192.0.2.164")

    def test_only_admin_can_record_incidents_and_credentials(self):
        self.assertEqual(self.client.get(self.console).status_code, 403)
        self.client.force_login(self.patient)
        self.assertEqual(self.client.post(self.console).status_code, 403)
        self.client.force_login(self.admin)
        self.assertContains(self.client.get(self.console), "الحوادث المفتوحة")
        self.assertEqual(self.client.post(self.console, {"action": "incident", "category": "privacy",
                                                        "reference": "sample-12"}).status_code, 302)
        row = Incident.objects.get()
        self.client.post(self.console, {"action": "close", "number": row.pk, "confirm": "on"})
        row.refresh_from_db()
        self.assertEqual(row.closed_by, self.admin)
        self.assertEqual(self.client.get(self.console, {"provider": self.patient.pk}).status_code, 404)
        doctor = Account.objects.create_user("provider-review", role="doctor", is_active=False)
        route = f"{self.console}?provider={doctor.pk}"
        data = dict(reference="sample", authority="fixture", verified=True,
                    expires=timezone.localdate()-timedelta(days=1))
        self.assertEqual(self.client.post(route, data).status_code, 400)
        data["expires"] = timezone.localdate()+timedelta(days=1)
        self.assertEqual(self.client.post(route, data).status_code, 302)
        self.assertContains(self.client.get(route), "تم التحقق")
        self.assertEqual(CredentialReview.objects.get().reviewer, self.admin)
        doctor.refresh_from_db()
        self.assertFalse(doctor.is_active)

    @override_settings(HADER_REQUIRE_PROVIDER_CREDENTIALS=True)
    def test_access_and_directory_follow_latest_provider_review(self):
        doctor = Account.objects.create_user(
            "provider-eligibility@example.invalid", password=self.password, role="doctor", is_active=False,
        )
        path = f"/v2/admin/accounts/{doctor.pk}/access"
        api = APIClient(REMOTE_ADDR="192.0.2.165")
        api.force_authenticate(self.admin)
        self.assertEqual(api.put(path, {"approved": True}, format="json").status_code, 409)
        review = CredentialReview.objects.create(
            provider=doctor, reviewer=self.admin, verified=True, expires=timezone.localdate(),
            authority="fixture", reference="synthetic-reference",
        )
        self.assertEqual(api.put(path, {"approved": True}, format="json").status_code, 204)
        self.assertIsNotNone(PortalBackend().get_user(doctor.pk))
        self.assertTrue(Account.objects.filter(available(""), pk=doctor.pk).exists())
        self.client.force_login(self.admin)
        self.assertContains(self.client.get(self.console), doctor.username)
        with patch("native.provider_credentials.timezone.localdate", return_value=review.expires + timedelta(days=1)):
            self.assertIsNone(PortalBackend().get_user(doctor.pk))
            self.assertFalse(Account.objects.filter(available(""), pk=doctor.pk).exists())
            self.assertEqual(api.put(path, {"approved": True}, format="json").status_code, 409)
        revocation = dict(reference="withdrawn", authority="fixture", expires=review.expires)
        url = f"{self.console}?provider={doctor.pk}"
        self.assertEqual(self.client.post(url, revocation).status_code, 302)
        doctor.refresh_from_db()
        self.assertFalse(doctor.is_active)
        self.assertIsNone(PortalBackend().get_user(doctor.pk))

    def test_private_receipt_survives_approved_removal(self):
        data = {"identifier": "07800000123", "password": self.password, "confirm": "yes"}
        self.assertEqual(Client(enforce_csrf_checks=True).post(self.public, data).status_code, 403)
        self.assertContains(self.client.get(self.public), "متابعة طلب سابق")
        self.assertContains(self.client.post(self.public, {**data, "confirm": ""}), "تعذر")
        page = self.client.post(self.public, data)
        self.assertIn("no-store", page["Cache-Control"])
        receipt = page.context["receipt"]
        self.assertEqual(receipt, self.client.post(self.public, data).context["receipt"])
        self.assertEqual(VerifiedErasure.objects.count(), 1)
        number = receipt["id"]
        self.client.force_login(self.admin)
        self.assertContains(self.client.get(self.console), "إحالة للمشغّل")
        decision = dict(number=number, confirm="on")
        self.assertEqual(self.client.post(self.console, dict(decision, action="notify")).status_code, 400)
        self.assertEqual(self.client.post(self.console, dict(decision, action="queue")).status_code, 302)
        with TemporaryDirectory() as root, patch.dict(os.environ, HADER_ERASURE_APPROVAL_DIR=root):
            with self.assertRaises(CommandError):
                call_command("process_erasure_queue")
            self.assertTrue(Account.objects.filter(pk=self.patient.pk).exists())
            Path(root, f"{number}.json").write_text(json.dumps(dict(
                ticket=number, account=str(self.patient.pk), policy="fixture",
                release_all=True, release_after=timezone.now().isoformat())))
            call_command("process_erasure_queue")
        self.assertFalse(Account.objects.filter(pk=self.patient.pk).exists())
        self.assertEqual(self.client.post(self.console, dict(decision, action="notify")).status_code, 302)
        self.assertIsNotNone(PrivacyFollowup.objects.get().notified_at)
        self.client.logout()
        self.assertContains(self.client.post(self.public, {"action": "status", "code": "bad"}), "تعذر")
        result = self.client.post(self.public, {"action": "status", "code": receipt["receipt"]})
        self.assertContains(result, "حُذف الحساب")
        self.assertNotContains(result, self.patient.username)
