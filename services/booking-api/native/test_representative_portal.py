from secrets import token_urlsafe
from urllib.parse import parse_qs, urlsplit
from django.core import mail
from django.core.cache import cache
from django.test import Client, TestCase, override_settings
from .models import Account, Clinic, RepresentativeProfile

_FIXTURE_CREDENTIAL_1 = "FixtureA1!" + token_urlsafe(24)
_FIXTURE_CREDENTIAL_2 = "FixtureA1!" + token_urlsafe(24)


@override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
class RepresentativePortalTests(TestCase):
    def setUp(self):
        cache.clear()
        self.browser = Client(enforce_csrf_checks=True)
        self.csrf = self.browser.get("/v2/session").json()["csrfToken"]
        self.email = "representative-fixture@staging.invalid"
        self.password = _FIXTURE_CREDENTIAL_1
        self.admin = Account.objects.create_user("rep-admin", role="admin")
        self.doctor = Account.objects.create_user(
            "rep-clinician", role="doctor", full_name="Synthetic Doctor"
        )
        Clinic.objects.create(
            doctor=self.doctor, daily_limit=10, specialty_name="Synthetic specialty"
        )

    def post(self, path, body):
        return self.browser.post(
            path, body, content_type="application/json", HTTP_X_CSRFTOKEN=self.csrf
        )

    def test_registration_verification_approval_visit_and_notice(self):
        with self.captureOnCommitCallbacks(execute=True):
            response = self.post(
                "/v2/representatives/register",
                {
                    "email": self.email,
                    "password": self.password,
                    "full_name": "Synthetic Rep Name",
                    "phone": "07700000148",
                    "governorate": "Najaf",
                    "employer_type": "company",
                    "employer_name": "Synthetic employer",
                },
            )
        self.assertEqual(response.status_code, 202)
        account = Account.objects.get(username=self.email)
        profile = RepresentativeProfile.objects.get(account=account)
        self.assertEqual(profile.status, "pending_email")
        self.assertFalse(account.is_active)
        self.assertNotEqual(account.password, self.password)
        self.assertEqual(len(mail.outbox), 1)
        link = mail.outbox[0].body.splitlines()[-1]
        params = parse_qs(urlsplit(link).fragment)
        verification = {
            "account_id": params["verify_account"][0],
            "token": params["verify_token"][0],
            "email": self.email,
            "password": self.password,
        }
        status_url = f"/v2/admin/representatives/{account.pk}/status"
        self.client.force_login(self.admin)
        self.assertEqual(
            self.client.put(
                status_url, {"status": "approved"}, content_type="application/json"
            ).status_code,
            409,
        )
        self.assertEqual(
            self.post(
                "/v2/representatives/verify", {**verification, "password": _FIXTURE_CREDENTIAL_2}
            ).status_code,
            400,
        )
        self.assertEqual(self.post("/v2/representatives/verify", verification).status_code, 204)
        self.assertEqual(self.post("/v2/representatives/verify", verification).status_code, 400)
        self.assertEqual(
            self.post(
                "/v2/session", {"identifier": self.email, "password": self.password}
            ).status_code,
            403,
        )
        directory = self.client.get("/v2/admin/representatives").json()["results"]
        self.assertEqual(directory[0]["status"], "pending")
        self.assertEqual(
            self.client.put(
                status_url, {"status": "approved"}, content_type="application/json"
            ).status_code,
            204,
        )
        login = self.post("/v2/session", {"identifier": self.email, "password": self.password})
        self.assertEqual(login.status_code, 200)
        self.csrf = login.json()["csrfToken"]
        self.assertEqual(login.json()["account"]["representative"]["status"], "approved")
        self.assertEqual(self.browser.get("/v2/admin/representatives").status_code, 403)
        self.client.force_login(self.doctor)
        slot = self.client.post(
            "/v2/representatives/slots",
            {"starts": "09:00", "ends": "12:00", "capacity": 3},
            content_type="application/json",
        ).json()["id"]
        self.assertEqual(
            self.browser.get("/v2/representatives/slots").json()["results"][0]["doctor_name"],
            "Synthetic Doctor",
        )
        visit = self.post("/v2/representatives/visits", {"slot": slot, "notes": "Synthetic note"})
        self.assertEqual(visit.status_code, 201)
        self.assertEqual(self.post("/v2/representatives/visits", {"slot": slot}).status_code, 409)
        with self.captureOnCommitCallbacks(execute=True):
            result = self.client.patch(
                f"/v2/representatives/visits/{visit.json()['id']}",
                {"status": "approved", "entry_time": "10:00"},
                content_type="application/json",
            )
        self.assertEqual(result.status_code, 204)
        row = self.browser.get("/v2/representatives/visits").json()["results"][0]
        self.assertEqual(row["notes"], "Synthetic note")
        self.assertEqual(row["entry_time"], "10:00:00")
        self.assertEqual(
            self.browser.get("/v2/notifications").json()["results"][0]["title"],
            "موعد زيارة المندوب",
        )
        self.client.force_login(self.admin)
        self.assertEqual(
            self.client.put(
                status_url, {"status": "suspended"}, content_type="application/json"
            ).status_code,
            204,
        )
        self.assertEqual(self.browser.get("/v2/representatives/visits").status_code, 403)
