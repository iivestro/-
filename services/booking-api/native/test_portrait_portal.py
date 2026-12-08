from secrets import token_urlsafe
from io import BytesIO

from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client, TestCase
from PIL import Image

from .models import Account, Clinic, DoctorPortrait

_FIXTURE_CREDENTIAL_1 = "FixtureA1!" + token_urlsafe(24)


class PortraitPortalTests(TestCase):
    path = "/admin-doctor-photos.html"
    password = _FIXTURE_CREDENTIAL_1

    @classmethod
    def setUpTestData(cls):
        cls.admin = Account.objects.create_user(
            "portrait@hader.invalid", role="admin", password=cls.password
        )
        cls.patient = Account.objects.create_user(
            "patient@hader.invalid", role="patient", password=cls.password
        )
        doctor = Account.objects.create_user(
            "doctor@hader.invalid", role="doctor", full_name="طبيب تجريبي"
        )
        cls.clinic = Clinic.objects.create(doctor=doctor, daily_limit=2)

    def setUp(self):
        cache.clear()
        self.client = Client(enforce_csrf_checks=True)
        self.selected = f"{self.path}?doctor={self.clinic.pk}"
        self.image_url = f"/doctor-portraits/{self.clinic.pk}"

    def submit(self, url, action, **data):
        self.client.get(url, secure=True)
        return self.client.post(
            url,
            {"action": action, **data},
            secure=True,
            HTTP_ORIGIN="https://testserver",
            HTTP_X_CSRFTOKEN=self.client.cookies["csrftoken"].value,
        )

    def login(self, account):
        return self.submit(self.path, "login", email=account.username, password=self.password)

    def image(self, color):
        output = BytesIO()
        Image.new("RGB", (4, 4), color).save(output, "PNG")
        return output.getvalue()

    def upload(self, content):
        return self.submit(
            self.selected, "save", image=SimpleUploadedFile("photo.png", content, "image/png")
        )

    def test_no_script_and_portrait_lifecycle(self):
        response = self.client.get(self.path, secure=True)
        self.assertNotContains(response, "<script")
        self.assertIn("script-src 'none'", response["Content-Security-Policy"])
        self.assertEqual(response["Referrer-Policy"], "same-origin")
        self.assertEqual(self.login(self.admin).status_code, 302)
        self.assertContains(self.client.get(self.path + "?q=تجريبي", secure=True), "طبيب تجريبي")
        self.assertEqual(self.upload(self.image("blue")).status_code, 302)
        self.assertContains(self.client.get(self.selected, secure=True), self.image_url)
        self.assertEqual(self.client.get(self.image_url, secure=True).content, self.image("blue"))
        self.assertEqual(self.upload(b"invalid").status_code, 400)
        self.assertEqual(self.client.get(self.image_url, secure=True).content, self.image("blue"))
        self.assertEqual(self.upload(self.image("green")).status_code, 302)
        self.assertEqual(self.client.get(self.image_url, secure=True).content, self.image("green"))
        self.assertEqual(self.submit(self.selected, "delete").status_code, 302)
        self.assertEqual(self.client.get(self.image_url, secure=True).status_code, 404)
        self.assertEqual(self.submit(self.path, "logout").status_code, 302)
        self.assertContains(self.client.get(self.path, secure=True), "دخول الإدارة")

    def test_csrf_and_non_admin_permissions(self):
        self.assertEqual(
            self.client.post(self.path, {"action": "login"}, secure=True).status_code, 403
        )
        self.assertEqual(self.login(self.patient).status_code, 403)
        self.assertEqual(self.client.get(self.image_url, secure=True).status_code, 403)
        self.client.force_login(self.patient)
        self.assertEqual(self.upload(self.image("blue")).status_code, 403)
        self.assertEqual(self.submit(self.selected, "delete").status_code, 403)
        self.assertFalse(DoctorPortrait.objects.exists())
