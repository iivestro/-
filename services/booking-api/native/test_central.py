from datetime import timedelta
from io import BytesIO
from secrets import token_urlsafe
from unittest.mock import patch

from cryptography.fernet import Fernet
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client, TestCase, override_settings
from django.urls import reverse
from django.utils import timezone
from PIL import Image
from .admin_mfa import SESSION_KEY
from .models import (
    Account,
    AdminAuthenticator,
    Clinic,
    CredentialReview,
    HomeProvider,
    HomeRequest,
    LicenseFile,
)


@override_settings(
    HADER_ADMIN_MFA_REQUIRED=True,
    HADER_ADMIN_MFA_KEY=Fernet.generate_key(),
    HADER_MOBILE_ADMIN_ONLY=True,
    MEDICAL_CLAMAV_HOST="",
    HADER_LIMIT_REDIS_URL="",
)
class CentralTests(TestCase):
    def setUp(self):
        self.owner = Account.objects.create_user("founder", role="admin")
        AdminAuthenticator.objects.create(account=self.owner, encrypted_key=b"unused")
        self.authenticate(self.client, self.owner)
        password = token_urlsafe(24)
        self.data = dict(
            full_name="New User",
            email="new@example.invalid",
            password=password,
            confirmation=password,
            action="save",
        )

    def authenticate(self, client, account):
        client.force_login(account)
        session = client.session
        session[SESSION_KEY] = str(account.adminauthenticator.revision)
        session.save()

    def test_delegation(self):
        response = self.client.post(reverse("managers"), self.data)
        self.assertContains(response, "تفعيل المصادقة الثنائية")
        delegate = Account.objects.get(email=self.data["email"])
        self.assertTrue(delegate.check_password(self.data["password"]))
        client = Client()
        client.force_login(delegate)
        self.assertEqual(client.get(reverse("managers")).status_code, 403)
        self.authenticate(client, delegate)
        self.assertEqual(
            client.post(
                reverse("manager", args=[self.owner.pk]), {"action": "disable"}
            ).status_code,
            403,
        )
        self.assertEqual(client.get(reverse("managers")).status_code, 200)
        for action in ["disable", "enable"]:
            self.assertEqual(
                self.client.post(
                    reverse("manager", args=[delegate.pk]), dict(action=action)
                ).status_code,
                302,
            )
        self.assertEqual(client.get(reverse("managers")).status_code, 403)

    def test_talk(self):
        self.assertEqual(
            self.client.post(
                reverse("talk-create"), {**self.data, "specialty": "طب عام"}
            ).status_code,
            302,
        )
        doctor = Account.objects.get(role="talk_doctor")
        self.assertFalse(Clinic.objects.filter(doctor=doctor).exists())
        route = reverse("talk-account", args=[doctor.pk])
        self.assertEqual(self.client.post(route, {"action": "enable"}).status_code, 400)
        CredentialReview.objects.create(
            provider=doctor,
            reviewer=self.owner,
            verified=True,
            expires=timezone.localdate(),
        )
        self.assertEqual(self.client.post(route, {"action": "enable"}).status_code, 302)
        doctor.refresh_from_db()
        self.assertTrue(doctor.is_active and doctor.doctortalkprovider.approved)
        self.assertEqual(
            self.client.post(route, {"action": "disable"}).status_code, 302
        )
        doctor.refresh_from_db()
        self.assertFalse(doctor.is_active or doctor.doctortalkprovider.approved)

    def test_review(self):
        center = Account.objects.create_user("center", role="medical_center")
        route = reverse("licenses") + "?provider=" + str(center.pk)
        data = dict(
            action="review",
            reference="123",
            authority="جهة",
            expires=timezone.localdate(),
            decision="approve",
            confirm="on",
        )
        self.assertEqual(self.client.post(route, data).status_code, 400)

        def upload():
            buf = BytesIO()
            Image.new("RGB", (4, 4)).save(buf, "PNG")
            return self.client.post(
                route,
                dict(
                    action="upload",
                    kind="facility",
                    file=SimpleUploadedFile("file.png", buf.getvalue()),
                ),
            )

        self.assertEqual(upload().status_code, 400)
        self.assertFalse(LicenseFile.objects.exists())
        with (
            self.settings(MEDICAL_CLAMAV_HOST="scanner"),
            patch("native.medical_files.scan") as scan,
        ):
            response = upload()
            self.assertEqual(response.status_code, 302)
            self.assertEqual(response.url, route)
            scan.assert_called_once()
        self.assertFalse(CredentialReview.objects.exists())
        url = reverse("license-file", args=[LicenseFile.objects.get().pk])
        self.assertEqual(Client().get(url).status_code, 403)
        self.assertIn("no-store", self.client.get(url)["Cache-Control"])
        self.assertEqual(self.client.post(route, data).status_code, 302)
        self.assertTrue(CredentialReview.objects.get().verified)
        self.assertContains(self.client.get(reverse("licenses")), "ينتهي خلال")

    def test_home(self):
        person = Account.objects.create_user("user", full_name="مراجع")
        lab = Account.objects.create_user(
            "lab", role="home_service_provider", full_name="مختبر"
        )
        provider = HomeProvider.objects.create(account=lab, kind="lab")
        now = timezone.now()
        HomeRequest.objects.create(provider=provider, patient=person, arrival=now)
        page = reverse("portal-admin-bookings")
        self.assertContains(self.client.get(page), "مراجع</td>")
        self.assertContains(
            self.client.get(
                page, dict(kind="lab", date=timezone.localdate(), q="مختبر")
            ),
            "مراجع</td>",
        )
        self.assertNotContains(
            self.client.get(page, dict(date=timezone.localdate() + timedelta(days=1))),
            "مراجع</td>",
        )

    def test_clinicians_cannot_use_chat_or_private_files(self):
        for role in ("doctor", "center_doctor"):
            regular = Account.objects.create_user(role, role=role)
            browser = Client()
            browser.force_login(regular)
            for path in (
                "/v2/talk-to-doctor",
                reverse("licenses"),
                reverse("license-file", args=[1]),
                reverse("managers"),
            ):
                self.assertEqual(browser.get(path, secure=True).status_code, 403)

    def test_mixed_paging(self):
        from .models import Appointment

        patient = Account.objects.create_user("mixed-patient")
        doctor = Account.objects.create_user("mixed-doctor", role="doctor")
        clinic = Clinic.objects.create(doctor=doctor, daily_limit=30)
        provider = HomeProvider.objects.create(
            account=Account.objects.create_user(
                "mixed-nurse", role="home_service_provider"
            ),
            kind="nurse_female",
        )
        now = timezone.now()
        Appointment.objects.bulk_create(
            [
                Appointment(
                    patient=patient,
                    clinic=clinic,
                    created_at=now,
                    requested_date=timezone.localdate() + timedelta(days=n),
                )
                for n in range(28)
            ]
        )
        HomeRequest.objects.bulk_create(
            [HomeRequest(patient=patient, provider=provider) for _ in range(29)]
        )
        HomeRequest.objects.filter(provider=provider).update(created_at=now)
        HomeRequest.objects.filter(pk=HomeRequest.objects.first().pk).update(
            created_at=None
        )
        api = "/v2/admin/bookings"
        first = self.client.get(api).json()
        second = self.client.get(api, {"cursor": first["next"]}).json()
        self.assertIsNone(second["next"])
        all_rows = first["results"] + second["results"]
        self.assertEqual(len({row["id"] for row in all_rows}), 57)
        self.assertIsNone(all_rows[-1]["created_at"])
        self.assertEqual(
            self.client.get(
                api, {"cursor": first["next"], "date": timezone.localdate()}
            ).status_code,
            400,
        )
