from django.core import mail
from django.core.cache import cache
from django.test import Client, TestCase, override_settings
from .models import Account


@override_settings(HADER_LEGACY_WORKFLOWS=False, HADER_MOBILE_ADMIN_ONLY=True,
                   HADER_NATIVE_ONBOARDING_ONLY=True,
                   EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
class DirectOnboardingTests(TestCase):
    password = "Synthetic-Direct-Only-932!"

    def setUp(self):
        cache.clear()
        self.admin = Account.objects.create_user("direct-admin@fixture.invalid", role="admin")
        self.browser = Client(enforce_csrf_checks=True)
        self.browser.force_login(self.admin)
        self.mobile = Client(enforce_csrf_checks=True)

    def write(self, client, path, body, method="post"):
        token = client.get("/v2/session", secure=True).json()["csrfToken"]
        return getattr(client, method)(path, body, content_type="application/json",
                                      secure=True, HTTP_ORIGIN="https://testserver", HTTP_X_CSRFTOKEN=token)

    def test_representative_submits_without_mail_and_still_needs_admin_approval(self):
        body = {"email": "rep-direct@fixture.invalid", "password": self.password,
                "full_name": "Synthetic Rep Name", "phone": "07700000842", "governorate": "Najaf",
                "employer_type": "company", "employer_name": "Fixture Office"}
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.write(self.mobile, "/v2/representatives/register", body).status_code, 202)
        account = Account.objects.get(username=body["email"])
        self.assertEqual(account.representativeprofile.status, "pending")
        self.assertFalse(account.is_active)
        self.assertTrue(account.check_password(self.password))
        self.assertEqual(len(mail.outbox), 0)
        login = {"identifier": body["email"], "password": self.password}
        self.assertEqual(self.write(self.mobile, "/v2/session", login).status_code, 403)
        path = f"/v2/admin/representatives/{account.pk}/status"
        self.assertEqual(self.write(self.browser, path, {"status": "approved"}, "put").status_code, 204)
        self.assertEqual(self.write(self.mobile, "/v2/session", login).status_code, 200)

    def test_admin_creates_doctor_with_password_and_no_invitation(self):
        body = {"email": "doctor-direct@fixture.invalid", "role": "doctor", "full_name": "Synthetic Doctor",
                "governorate": "Najaf", "password": self.password}
        self.assertEqual(self.write(self.mobile, "/v2/admin/accounts", body).status_code, 403)
        with self.captureOnCommitCallbacks(execute=True):
            response = self.write(self.browser, "/v2/admin/accounts", body)
        self.assertEqual(response.status_code, 201)
        account = Account.objects.get(username=body["email"])
        self.assertTrue(account.is_active)
        self.assertTrue(account.check_password(self.password))
        self.assertEqual(len(mail.outbox), 0)
        self.assertEqual(self.write(self.mobile, "/v2/session", {"identifier": body["email"],
                                                               "password": self.password}).status_code, 200)
        self.assertEqual(self.write(self.browser, "/v2/admin/accounts", body).status_code, 409)

    def test_retired_paths_and_role_are_unavailable(self):
        for path in ("/emergency.html", "/emergency-chat.html", "/portal/emergency",
                     "/v2/emergency/chats", "/v2/emergency/guest", "/functions/v1/emergency-chat",
                     "/portal/activate", "/portal/representative-verify"):
            self.assertEqual(self.mobile.get(path, secure=True).status_code, 404, path)
        for path in ("/v2/activate", "/v2/representatives/verify", "/v2/admin/invitations"):
            self.assertEqual(self.write(self.mobile, path, {}).status_code, 404, path)
        account = Account.objects.create_user("retired@fixture.invalid", role="emergency_doctor",
                                              password=self.password)
        self.assertEqual(self.write(self.mobile, "/v2/session", {"identifier": account.username,
                                                               "password": self.password}).status_code, 403)
        self.assertNotContains(self.browser.get("/portal/admin/accounts", secure=True), "بوابة طبيب الطوارئ")
