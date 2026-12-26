import json
import os
from datetime import timedelta
from unittest.mock import patch

from django.core.management import call_command, CommandError
from django.utils import timezone

from .models import Appointment, Clinic, ErasureReceipt, History, Record, VerifiedErasure
from pathlib import Path
from secrets import token_urlsafe
from tempfile import TemporaryDirectory

from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from .models import Account, Delegation, Notice, RegistrationConsent, RegistrationPolicySnapshot, Ticket


class PrivacyRequestsTests(TestCase):
    def setUp(self):
        self.client = APIClient(REMOTE_ADDR="192.0.2.222")
        self.password = "FixtureA1!" + token_urlsafe(24)

    def test_registration_records_exact_policy_version(self):
        with TemporaryDirectory() as directory, override_settings(HADER_LEGAL_DOCUMENT_DIR=directory):
            Path(directory, "privacy.txt").write_text("privacy fixture", encoding="utf-8")
            Path(directory, "terms.txt").write_text("terms fixture", encoding="utf-8")
            version = self.client.get("/v2/legal/registration").json()["version"]
            data = {"phone": "07801234567", "password": self.password, "full_name": "Synthetic User",
                    "governorate": "Najaf", "age": 30}
            self.assertEqual(self.client.post("/v2/patients", data, format="json").status_code, 400)
            self.assertEqual(self.client.post("/v2/patients", {**data, "accept_policies": True,
                "policy_version": "0" * 64}, format="json").status_code, 400)
            self.assertEqual(self.client.post("/v2/patients", {**data, "accept_policies": True,
                "policy_version": version}, format="json").status_code, 201)
            self.assertEqual(RegistrationConsent.objects.get().document_version, version)
            Path(directory, "terms.txt").write_text("revised terms fixture", encoding="utf-8")
            self.assertNotEqual(self.client.get("/v2/legal/registration").json()["version"], version)
            snapshot = RegistrationPolicySnapshot.objects.get(pk=version)
            self.assertEqual(snapshot.documents["terms"], "terms fixture")
            self.assertEqual(snapshot.documents["privacy"], "privacy fixture")

    def test_deletion_requires_reauthentication_and_is_not_completion(self):
        account = Account.objects.create_user("synthetic-delete", password=self.password, role="patient")
        self.client.force_authenticate(user=account)
        route = "/v2/account/deletion-request"
        self.assertEqual(self.client.post(route, {"password": token_urlsafe(24), "confirm": True}, format="json").status_code, 403)
        self.assertEqual(self.client.post(route, {"password": self.password}, format="json").status_code, 400)
        data = {"password": self.password, "confirm": True}
        for _ in range(2):
            response = self.client.post(route, data, format="json")
            self.assertEqual(response.status_code, 202)
            self.assertEqual(response.json()["status"], "requested")
        self.assertEqual(Ticket.objects.filter(owner=account).count(), 1)
        account.refresh_from_db()
        self.assertTrue(account.is_active)
        self.assertEqual(VerifiedErasure.objects.get().ticket_id, response.json()["id"])
        self.assertEqual(self.client.post(route, data, format="json").status_code, 202)
        self.assertEqual(self.client.post(route, data, format="json").status_code, 429)

    def test_professional_deletion_notifies_only_privacy_admins_once(self):
        owner = Account.objects.create_user("privacy-owner", role="admin")
        delegated = Account.objects.create_user("privacy-delegate", role="admin")
        other = Account.objects.create_user("other-delegate", role="admin")
        Delegation.objects.create(account=delegated, creator=owner, permissions=["privacy"])
        Delegation.objects.create(account=other, creator=owner, permissions=["bookings"])
        account = Account.objects.create_user("hospital-erasure", role="hospital", password=self.password)
        self.client.force_authenticate(user=account)
        data = {"password": self.password, "confirm": True}
        for _ in range(2):
            response = self.client.post("/v2/account/deletion-request", data, format="json")
            self.assertEqual(response.status_code, 202)
        self.assertEqual(set(Notice.objects.filter(title="طلب حذف حساب جديد").values_list("recipient_id", flat=True)),
                         {owner.pk, delegated.pk})
        self.assertEqual(Notice.objects.filter(title="طلب حذف حساب جديد").count(), 2)
        self.assertTrue(VerifiedErasure.objects.filter(account=account).exists())

    @override_settings(HADER_REQUIRE_POLICIES=True, HADER_MIN_SIGNUP_AGE=0)
    def test_release_requires_approved_age_and_rejects_underage(self):
        with TemporaryDirectory() as directory, override_settings(HADER_LEGAL_DOCUMENT_DIR=directory):
            for name in ("privacy.txt", "terms.txt"):
                Path(directory, name).write_text("fixture", encoding="utf-8")
            route = "/v2/legal/registration"
            self.assertEqual(self.client.get(route).status_code, 503)
            with override_settings(HADER_MIN_SIGNUP_AGE=21):
                response = self.client.get(route).json()
                self.assertEqual(response["minimumAge"], 21)
                data = {"phone": "07801234567", "password": self.password, "full_name": "Fixture",
                        "governorate": "Najaf", "age": 20, "accept_policies": True,
                        "policy_version": response["version"]}
                self.assertEqual(self.client.post("/v2/patients", data, format="json").status_code, 400)
                self.assertFalse(Account.objects.exists())
            with override_settings(HADER_MIN_SIGNUP_AGE=22):
                self.assertNotEqual(self.client.get(route).json()["version"], response["version"])


class ErasureTests(TestCase):
    def setUp(self):
        self.account = Account.objects.create_user("fixture-patient", role="patient")
        self.ticket = Ticket.objects.create(owner=self.account, subject="طلب حذف الحساب — موثّق")
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.enterContext(patch.dict(os.environ, HADER_ERASURE_APPROVAL_DIR=directory.name))
        self.path = Path(directory.name, f"{self.ticket.pk}.json")
        self.decision = dict(ticket=self.ticket.pk, policy="fixture", release_all=True,
                             account=str(self.account.pk), release_after=timezone.now().isoformat())

    def resolve(self, **changes):
        self.path.write_text(json.dumps({**self.decision, **changes}), encoding="utf-8")
        call_command("resolve_erasure", str(self.ticket.pk))

    def test_forged_ticket_and_retention_hold_cannot_erase(self):
        with self.assertRaises(CommandError):
            self.resolve()
        VerifiedErasure.objects.create(account=self.account, ticket=self.ticket)
        with self.assertRaises(CommandError):
            self.resolve(release_after=(timezone.now() + timedelta(days=1)).isoformat())
        with self.assertRaises(CommandError):
            self.resolve(release_all=False)
        doctor = Account.objects.create_user("fixture-doctor", role="doctor")
        clinic = Clinic.objects.create(doctor=doctor, daily_limit=1)
        Appointment.objects.create(patient=self.account, clinic=clinic, requested_date=timezone.localdate())
        with self.assertRaises(CommandError):
            self.resolve()
        self.assertTrue(VerifiedErasure.objects.exists())
        self.assertTrue(Ticket.objects.exists())
        self.assertFalse(ErasureReceipt.objects.exists())

    @patch("native.management.commands.resolve_erasure.storage")
    def test_approved_erasure_retries_only_owned_object_versions(self, storage):
        VerifiedErasure.objects.create(account=self.account, ticket=self.ticket)
        History.objects.create(patient=self.account)
        record = Record.objects.create(patient=self.account)
        key = f"{self.account.pk}/{record.pk}"
        client = storage.return_value
        client.get_paginator.return_value.paginate.return_value = [
            {"Versions": [{"Key": key, "VersionId": "v1"}, {"Key": key+"2", "VersionId": "v2"}]}]
        client.delete_object.side_effect = TimeoutError
        with self.assertRaises(TimeoutError):
            self.resolve()
        self.assertFalse(Account.objects.exists())
        self.assertFalse(History.objects.exists())
        self.assertFalse(Record.objects.exists())
        self.assertIsNone(ErasureReceipt.objects.get().completed_at)
        client.delete_object.side_effect = None
        client.list_object_versions.return_value = {}
        self.resolve()
        self.resolve()
        self.assertEqual(client.delete_object.call_count, 2)
        self.assertEqual(client.delete_object.call_args.kwargs["Key"], key)
        self.assertIsNotNone(ErasureReceipt.objects.get().completed_at)
        self.assertEqual(ErasureReceipt.objects.get().pending_keys, [])

    def test_completed_erasure_notifies_admin_once(self):
        owner = Account.objects.create_user("erasure-admin", role="admin")
        VerifiedErasure.objects.create(account=self.account, ticket=self.ticket)
        self.resolve()
        self.resolve()
        self.assertFalse(Account.objects.filter(pk=self.account.pk).exists())
        self.assertEqual(Notice.objects.filter(recipient=owner, title="اكتمل حذف حساب").count(), 1)
