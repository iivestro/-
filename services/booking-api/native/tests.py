import uuid
from django.conf import settings
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client, TestCase
from .models import Account
from .views import storage


class NativeIntegrationTests(TestCase):
    def setUp(self):
        cache.clear()
        self.browser = Client(enforce_csrf_checks=True)
        self.password = "Hader-fixture-27-private"
        self.registration = {"phone": "07700000001", "password": self.password,
                             "age": 24, "full_name": "Synthetic Patient", "governorate": "Najaf"}
        self.csrf = self.browser.get("/v2/session").json()["csrfToken"]

    def post(self, url, body):
        return self.browser.post(url, body, content_type="application/json", HTTP_X_CSRFTOKEN=self.csrf)

    def sign_in(self):
        self.assertEqual(self.post("/v2/patients", self.registration).status_code, 201)
        response = self.post("/v2/session", {"identifier": "+9647700000001", "password": self.password})
        self.assertEqual(response.status_code, 200)
        self.csrf = response.json()["csrfToken"]
        return Account.objects.get(username="+9647700000001")

    def test_session_csrf_logout_and_duplicate(self):
        self.assertEqual(self.browser.post("/v2/patients", self.registration,
                         content_type="application/json").status_code, 403)
        self.registration["role"] = "admin"
        user = self.sign_in()
        self.assertEqual(user.role, "patient")
        self.assertNotEqual(user.password, self.password)
        self.assertEqual(self.post("/v2/patients", self.registration).status_code, 400)
        self.assertEqual(self.browser.delete("/v2/session", HTTP_X_CSRFTOKEN=self.csrf).status_code, 204)
        self.assertEqual(self.browser.get("/v2/medical/history").status_code, 403)

    def test_history_owner_and_provider(self):
        self.sign_in()
        response = self.browser.put("/v2/medical/history", {"chronic_conditions": "synthetic",
            "current_complaints": ""}, content_type="application/json", HTTP_X_CSRFTOKEN=self.csrf)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.browser.get("/v2/medical/history").json()["data"]["chronic_conditions"], "synthetic")
        other = Account.objects.create_user("other")
        self.client.force_login(other)
        self.assertIsNone(self.client.get("/v2/medical/history").json()["data"])
        other.role = "doctor"
        other.save()
        self.assertEqual(self.client.get("/v2/medical/history").status_code, 403)

    def test_owned_private_object(self):
        self.sign_in()
        response = self.browser.post("/v2/medical/records", {"title": "synthetic",
            "file": SimpleUploadedFile("report.pdf", b"synthetic report")}, HTTP_X_CSRFTOKEN=self.csrf)
        self.assertEqual(response.status_code, 201)
        pk = response.json()["id"]
        key = f"{Account.objects.get(username='+9647700000001').pk}/{pk}"
        self.addCleanup(storage().delete_object, Bucket=settings.S3_BUCKET, Key=key)
        url = "/v2/medical/records/" + pk
        self.assertEqual(self.browser.get("/v2/medical/records").json()["results"][0]["id"], pk)
        self.assertEqual(b"".join(self.browser.get(url).streaming_content), b"synthetic report")
        self.client.force_login(Account.objects.create_user(str(uuid.uuid4())))
        self.assertEqual(self.client.get(url).status_code, 404)

    def test_shared_login_throttle(self):
        for _ in range(14):
            response = self.post("/v2/session", {"identifier": "unknown", "password": "invalid"})
        self.assertEqual(response.status_code, 429)

    def test_booking_capacity_ownership_and_transition(self):
        from django.utils import timezone
        from booking.contracts import BAGHDAD
        from .models import Clinic
        self.sign_in()
        doctor = Account.objects.create_user("clinician", role="doctor")
        Clinic.objects.create(doctor=doctor, daily_limit=1)
        payload = {"kind": "doctor", "doctor_id": str(doctor.pk),
                   "requested_date": timezone.localdate(timezone=BAGHDAD).isoformat()}
        row = self.post("/v2/bookings", payload)
        self.assertEqual(row.status_code, 201)
        self.assertEqual(self.post("/v2/bookings", payload).status_code, 409)
        decision = {"kind": "doctor", "action": "reject", "appointment_id": row.json()["id"],
                    "rejection_reason": "synthetic"}
        self.client.force_login(Account.objects.create_user("other-doctor", role="doctor"))
        self.assertEqual(self.client.post("/v2/bookings/decision", decision, "application/json").status_code, 404)
        self.client.force_login(doctor)
        self.assertEqual(self.client.post("/v2/bookings/decision", decision, "application/json").status_code, 200)
        self.assertEqual(self.client.post("/v2/bookings/decision", decision, "application/json").status_code, 409)
        self.assertEqual(self.post("/v2/bookings", payload).status_code, 201)
