from secrets import token_urlsafe
from django.core.cache import cache
from django.test import Client, TestCase

from .models import Account, Device

_FIXTURE_CREDENTIAL_1 = "FixtureA1!" + token_urlsafe(24)


class ManagedAccountAccessTests(TestCase):
    def setUp(self):
        cache.clear()
        self.admin = Account.objects.create_user("fixture-operator", role="admin")
        self.clinician = Account.objects.create_user(
            "fixture-clinician", role="doctor", password=_FIXTURE_CREDENTIAL_1
        )
        self.patient = Account.objects.create_user("fixture-client")

    def test_suspend_reactivate_and_deny_old_session(self):
        old = Client()
        old.force_login(self.clinician)
        self.assertEqual(old.get("/v2/session").json()["role"], "doctor")
        Device.objects.create(
            identity="test-device",
            account=self.clinician,
            session_id=old.session.session_key,
            subscription={"expo": "ExpoPushToken[SyntheticAccessFixture]"},
        )
        password = self.clinician.password
        path = f"/portal/admin/account-access/{self.clinician.pk}"
        admin = Client(enforce_csrf_checks=True)
        admin.force_login(self.admin)
        response = admin.get("/portal/admin/accounts", secure=True)
        self.assertContains(response, path)
        token = admin.cookies["csrftoken"].value
        self.assertEqual(
            admin.post(
                path,
                {"approved": "no", "csrfmiddlewaretoken": token},
                secure=True,
                HTTP_ORIGIN="https://testserver",
            ).status_code,
            302,
        )
        self.assertFalse(Device.objects.filter(account=self.clinician).exists())
        self.assertEqual(
            admin.post(
                path,
                {"approved": "yes", "csrfmiddlewaretoken": token},
                secure=True,
                HTTP_ORIGIN="https://testserver",
            ).status_code,
            302,
        )
        self.clinician.refresh_from_db()
        self.assertTrue(self.clinician.is_active)
        self.assertEqual(self.clinician.password, password)
        self.assertIsNone(old.get("/v2/session").json()["role"])
        self.assertEqual(
            old.post(
                "/v2/session",
                {"identifier": self.clinician.username, "password": _FIXTURE_CREDENTIAL_1},
                content_type="application/json",
            ).status_code,
            200,
        )

    def test_nonadmin_and_out_of_scope_accounts_are_rejected(self):
        path = f"/v2/admin/accounts/{self.clinician.pk}/access"
        data = {"approved": False}
        self.client.force_login(self.patient)
        self.assertEqual(
            self.client.put(path, data, content_type="application/json").status_code, 403
        )
        self.client.force_login(self.admin)
        for account in (self.admin, self.patient):
            self.assertEqual(
                self.client.put(
                    f"/v2/admin/accounts/{account.pk}/access", data, content_type="application/json"
                ).status_code,
                404,
            )
        self.clinician.set_unusable_password()
        self.clinician.is_active = False
        self.clinician.save(update_fields=["password", "is_active"])
        self.assertEqual(
            self.client.put(path, {"approved": True}, content_type="application/json").status_code,
            409,
        )
        self.clinician.refresh_from_db()
        self.assertFalse(self.clinician.is_active)
