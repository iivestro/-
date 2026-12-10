from pathlib import Path
from secrets import token_urlsafe
from tempfile import TemporaryDirectory

from django.core.cache import cache
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from .models import Account, RegistrationConsent, Ticket


class PrivacyRequestsTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()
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
