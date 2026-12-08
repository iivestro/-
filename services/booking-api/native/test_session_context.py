from secrets import token_urlsafe
import uuid
from django.core.cache import cache
from django.test import Client, TestCase
from .models import Account, Clinic, HomeProvider

_FIXTURE_CREDENTIAL_1 = "FixtureA1!" + token_urlsafe(24)


class SessionContextTests(TestCase):
    def setUp(self):
        cache.clear()

    def test_anonymous_response_contains_no_identity(self):
        response = self.client.get("/v2/session")
        self.assertEqual(response.status_code, 200)
        self.assertIsNone(response.json()["account"])
        self.assertIsNone(response.json()["role"])
        self.assertIn("no-store", response["Cache-Control"])

    def test_patient_login_and_logout_scope(self):
        browser = Client(enforce_csrf_checks=True)
        account = Account.objects.create_user(
            "+9647700000010",
            password=_FIXTURE_CREDENTIAL_1,
            full_name="Synthetic Patient",
            governorate="Najaf",
        )
        Account.objects.create_user("another", full_name="Unrelated account")
        csrf = browser.get("/v2/session").json()["csrfToken"]
        response = browser.post(
            "/v2/session",
            {"identifier": "07700000010", "password": _FIXTURE_CREDENTIAL_1},
            content_type="application/json",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["role"], "patient")
        self.assertEqual(
            data["account"],
            {"id": str(account.pk), "full_name": "Synthetic Patient", "governorate": "Najaf"},
        )
        self.assertEqual(browser.get("/v2/session").json()["account"], data["account"])
        self.assertEqual(
            browser.delete("/v2/session", HTTP_X_CSRFTOKEN=data["csrfToken"]).status_code, 204
        )
        self.assertIsNone(browser.get("/v2/session").json()["account"])

    def test_clinician_legacy_and_native_ids_are_separate(self):
        center = Account.objects.create_user("center", role="medical_center")
        doctor = Account.objects.create_user("doctor", role="center_doctor")
        other = Account.objects.create_user("other-doctor", role="doctor")
        legacy = uuid.uuid4()
        Clinic.objects.create(doctor=doctor, center=center, legacy_id=legacy, daily_limit=10)
        Clinic.objects.create(doctor=other, legacy_id=uuid.uuid4(), daily_limit=10)
        self.client.force_login(doctor)
        data = self.client.get("/v2/session").json()
        self.assertEqual(data["role"], "center_doctor")
        self.assertEqual(
            data["account"]["clinic"],
            {"doctor_id": str(doctor.pk), "center_id": str(center.pk), "legacy_id": str(legacy)},
        )
        self.assertNotIn(str(other.pk), str(data))

    def test_home_provider_context(self):
        provider = Account.objects.create_user("lab", role="home_service_provider")
        legacy = uuid.uuid4()
        HomeProvider.objects.create(account=provider, legacy_id=legacy, kind="lab")
        self.client.force_login(provider)
        data = self.client.get("/v2/session").json()
        self.assertEqual(
            data["account"]["provider"],
            {"account_id": str(provider.pk), "legacy_id": str(legacy), "kind": "lab"},
        )
