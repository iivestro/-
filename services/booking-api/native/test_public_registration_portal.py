from secrets import token_urlsafe
from urllib.parse import parse_qs, urlsplit

from django.core import mail
from django.core.cache import cache
from django.test import Client, TestCase, override_settings

from .models import Account

_FIXTURE_CREDENTIAL_1 = "FixtureA1!" + token_urlsafe(24)


@override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
class PublicRegistrationPortalTests(TestCase):
    password = _FIXTURE_CREDENTIAL_1

    def setUp(self):
        cache.clear()
        self.browser = Client(enforce_csrf_checks=True)

    def submit(self, path, **data):
        self.browser.get(path, secure=True)
        token = self.browser.cookies["csrftoken"].value
        return self.browser.post(
            path,
            {"csrfmiddlewaretoken": token, **data},
            secure=True,
            HTTP_ORIGIN="https://testserver",
        )

    def test_public_web_patient_registration_login_and_logout(self):
        path = "/portal/register/patient"
        self.assertContains(self.browser.get("/patients.html"), path)
        params = {
            "full_name": "Synthetic Test Patient",
            "phone": "07700000515",
            "governorate": "Najaf",
            "password": self.password,
            "age": "32",
        }
        self.assertEqual(self.browser.post(path, params).status_code, 403)
        self.assertRedirects(
            self.submit(path, **params), "/patients.html", fetch_redirect_response=False
        )
        account = Account.objects.get(username="+9647700000515", role="patient")
        self.assertTrue(account.check_password(self.password))
        invalid = self.submit(path, **params)
        self.assertEqual(invalid.status_code, 400)
        self.assertNotContains(invalid, self.password, status_code=400)
        self.assertEqual(Account.objects.count(), 1)
        self.assertEqual(
            self.submit(
                "/patients.html", identifier=params["phone"], password=self.password
            ).status_code,
            302,
        )
        self.assertContains(self.browser.get("/"), "بوابة المراجعين")
        self.assertEqual(self.submit("/", operation="logout").status_code, 302)
        self.assertContains(self.browser.get("/patients.html"), "تسجيل الدخول")

    def test_representative_email_verification_and_admin_gate(self):
        path = "/portal/register/representative"
        self.assertContains(self.browser.get("/representatives.html"), 'id="signupButton"')
        self.assertContains(self.browser.get(path), "إنشاء حساب مندوب")
        email = "new-rep@fixture.invalid"
        with self.captureOnCommitCallbacks(execute=True):
            response = self.submit(
                path,
                email=email,
                phone="07700000517",
                full_name="Synthetic New Representative",
                governorate="Najaf",
                password=self.password,
                employer_name="Fixture office",
                employer_type="company",
            )
        verify = "/portal/representative-verify"
        self.assertRedirects(response, verify, fetch_redirect_response=False)
        account = Account.objects.get(username=email)
        self.assertFalse(account.is_active)
        message = mail.outbox[-1].body
        self.assertIn(f"{verify}?account={account.pk}", message)
        fragment = parse_qs(urlsplit(message.splitlines()[-1]).fragment)
        code = fragment["verify_token"][0]
        self.assertEqual(
            self.submit(
                verify, account_id=account.pk, token=code, email=email, password=self.password
            ).status_code,
            302,
        )
        account.refresh_from_db()
        self.assertFalse(account.is_active)
        self.assertEqual(account.representativeprofile.status, "pending")
        self.assertEqual(
            self.submit("/", identifier=email, password=self.password).status_code, 403
        )
        admin = Account.objects.create_user("fixture-admin", role="admin")
        self.client.force_login(admin)
        self.assertEqual(
            self.client.put(
                f"/v2/admin/representatives/{account.pk}/status",
                {"status": "approved"},
                content_type="application/json",
            ).status_code,
            204,
        )
        self.assertEqual(
            self.submit("/", identifier=email, password=self.password).status_code, 302
        )
        self.assertContains(self.browser.get("/"), "بوابة المندوبين")
