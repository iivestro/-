from secrets import token_urlsafe
from io import BytesIO
import re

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
        cls.admin = Account.objects.create_user("portrait@hader.invalid", role="admin", password=cls.password)
        cls.patient = Account.objects.create_user("patient@hader.invalid", role="patient", password=cls.password)
        doctor = Account.objects.create_user("doctor@hader.invalid", role="doctor", full_name="طبيب تجريبي")
        cls.clinic = Clinic.objects.create(doctor=doctor, daily_limit=2)

    def setUp(self):
        cache.clear()
        self.client = Client(enforce_csrf_checks=True)
        self.selected = f"/portal/admin/clinic-profile/{self.clinic.pk}"
        self.image_url = f"/doctor-portraits/{self.clinic.pk}"

    def submit(self, url, action, **data):
        self.client.get(url, secure=True)
        return self.client.post(url, {"photo_action": action, **data}, secure=True,
                                HTTP_ORIGIN="https://testserver",
                                HTTP_X_CSRFTOKEN=self.client.cookies["csrftoken"].value)

    def image(self, color):
        output = BytesIO()
        Image.new("RGB", (4, 4), color).save(output, "PNG")
        return output.getvalue()

    def upload(self, content):
        return self.submit(self.selected, "save", image=SimpleUploadedFile("photo.png", content, "image/png"))

    def test_no_script_and_portrait_lifecycle(self):
        self.assertEqual(self.client.get(self.path, secure=True).status_code, 302)
        self.client.force_login(self.admin)
        response = self.client.get(self.selected, secure=True)
        # Interactive location selection uses one reviewed, same-origin compiled TypeScript module.
        # No inline scripts, event attributes, third-party scripts, or eval are permitted.
        html = response.content.decode()
        scripts = re.findall(r"<script\b[^>]*>.*?</script\s*>", html, flags=re.I | re.S)
        self.assertEqual(scripts, ['<script type="module" src="/portal-assets/location-picker.js"></script>'])
        self.assertNotRegex(html, r"(?i)\son[a-z]+\s*=")
        csp = response["Content-Security-Policy"]
        self.assertIn("script-src 'self';", csp)
        self.assertNotIn("'unsafe-eval'", csp)
        self.assertNotIn("'unsafe-inline'", next(part for part in csp.split(";") if "script-src " in part))
        self.assertIn("frame-ancestors 'none'", csp)
        self.assertIn("form-action 'self'", csp)
        self.assertEqual(response["Referrer-Policy"], "same-origin")
        self.assertContains(response, "طبيب تجريبي")
        self.assertEqual(self.upload(self.image("blue")).status_code, 302)
        self.assertContains(self.client.get(self.selected, secure=True), self.image_url)
        self.assertEqual(self.client.get(self.image_url, secure=True).content, self.image("blue"))
        self.assertEqual(self.upload(b"invalid").status_code, 400)
        self.assertEqual(self.client.get(self.image_url, secure=True).content, self.image("blue"))
        self.assertEqual(self.upload(self.image("green")).status_code, 302)
        self.assertEqual(self.client.get(self.image_url, secure=True).content, self.image("green"))
        self.assertEqual(self.submit(self.selected, "delete").status_code, 302)
        self.assertEqual(self.client.get(self.image_url, secure=True).status_code, 404)
        self.assertEqual(self.submit(self.path, "save").status_code, 403)

    def test_csrf_and_non_admin_permissions(self):
        self.assertEqual(self.client.post(self.path, {"action": "login"}, secure=True).status_code, 403)
        self.assertEqual(self.client.get(self.image_url, secure=True).status_code, 403)
        self.client.force_login(self.patient)
        self.client.get("/", secure=True)
        self.assertEqual(self.upload(self.image("blue")).status_code, 403)
        self.assertEqual(self.submit(self.selected, "delete").status_code, 403)
        self.assertFalse(DoctorPortrait.objects.exists())
