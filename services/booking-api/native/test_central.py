from datetime import timedelta
from secrets import token_urlsafe

from cryptography.fernet import Fernet
from django.contrib.auth.hashers import make_password
from django.test import Client, TestCase, override_settings
from django.urls import reverse
from django.utils import timezone
from .admin_mfa import SESSION_KEY
from .models import (
    Account,
    AdminAuthenticator,
    Clinic,
    CredentialReview,
    DoctorTalkRoom,
    HomeProvider,
    HomeRequest,
    LicenseFile, Delegation, UserManagementGate,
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
        self.gate_code = token_urlsafe(24)
        UserManagementGate.objects.create(password_hash=make_password(self.gate_code))
        self.data = dict(
            full_name="New User",
            email="new@example.invalid",
            password=password,
            confirmation=password,
            action="save", permissions=["bookings"],
        )

    def authenticate(self, client, account):
        client.force_login(account)
        session = client.session
        session[SESSION_KEY] = str(account.adminauthenticator.revision)
        session.save()

    def test_delegation(self):
        self.assertContains(self.client.get(reverse("managers")), "رمز الدخول الإضافي")
        self.assertEqual(self.client.post(reverse("managers"), self.data).status_code, 403)
        self.assertEqual(self.client.post(reverse("managers"), {"action": "unlock", "gate_code": self.gate_code}).status_code, 302)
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
        self.assertEqual(client.get(reverse("managers")).status_code, 403)
        bookings = client.get("/portal/admin/bookings")
        self.assertContains(bookings, 'href="/portal/admin/bookings"')
        self.assertNotContains(bookings, 'href="/portal/admin/managers"')
        self.assertEqual(client.get("/v2/admin/bookings").status_code, 200)
        self.assertEqual(client.get("/portal/admin/accounts?role=doctor").status_code, 403)
        self.assertEqual(client.get("/v2/admin/metrics").status_code, 403)
        self.assertEqual(Delegation.objects.get(account=delegate).permissions, ["bookings"])
        for action in ["disable", "enable"]:
            self.assertEqual(
                self.client.post(
                    reverse("manager", args=[delegate.pk]), dict(action=action)
                ).status_code,
                302,
            )
        self.assertEqual(client.get(reverse("managers")).status_code, 403)

    def test_talk(self):
        fields = {**self.data, "specialty": "طب عام"}
        self.assertEqual(self.client.post(reverse("talk-create"), fields).status_code, 400)
        fields.update(office_confirm="on", office_expires=timezone.localdate())
        self.assertEqual(self.client.post(reverse("talk-create"), fields).status_code, 302)
        doctor = Account.objects.get(role="talk_doctor")
        self.assertFalse(Clinic.objects.filter(doctor=doctor).exists())
        self.assertTrue(doctor.is_active and doctor.doctortalkprovider.approved)
        route = reverse("talk-account", args=[doctor.pk])
        self.assertEqual(self.client.post(route, {"action": "disable"}).status_code, 302)
        doctor.refresh_from_db()
        self.assertFalse(doctor.is_active or doctor.doctortalkprovider.approved)
        self.assertEqual(self.client.post(route, {"action": "enable"}).status_code, 400)
        self.assertEqual(self.client.post(route, {"action": "enable", "office_confirm": "on",
                         "office_expires": timezone.localdate()}).status_code, 302)
        page = self.client.get(reverse("portal-doctor-talk"))
        self.assertNotContains(page, "نسخ الإقرار")
        self.assertNotContains(page, "حالة الخدمة")
        self.assertEqual(self.client.post(route, {"action": "archive"}).status_code, 400)
        patient = Account.objects.create_user("talk-archive-patient", role="patient")
        room = DoctorTalkRoom.objects.create(patient_id=patient.pk, doctor_id=doctor.pk)
        response = self.client.post(route, {"action": "archive", "confirm": "yes"})
        self.assertContains(response, "أنه المحادثات القائمة قبل حذف الطبيب.", status_code=400)
        doctor.refresh_from_db()
        self.assertTrue(doctor.is_active and doctor.doctortalkprovider.approved)
        self.assertIsNone(doctor.archived_at)
        room.ended_at = timezone.now()
        room.save(update_fields=["ended_at"])
        revision = doctor.session_revision
        response = self.client.post(route, {"action": "archive", "confirm": "yes"})
        self.assertRedirects(response, reverse("portal-doctor-talk"))
        doctor.refresh_from_db()
        self.assertFalse(doctor.is_active or doctor.doctortalkprovider.approved)
        self.assertIsNotNone(doctor.archived_at)
        self.assertNotEqual(doctor.session_revision, revision)
        self.assertTrue(DoctorTalkRoom.objects.filter(pk=room.pk).exists())
        self.assertNotContains(self.client.get(reverse("portal-doctor-talk")), doctor.full_name)
        self.assertEqual(self.client.get(route).status_code, 404)

    def test_review(self):
        center = Account.objects.create_user("center", role="medical_center", is_active=False)
        route = reverse("office-approval", args=[center.pk])
        self.assertEqual(self.client.get(reverse("licenses")).status_code, 410)
        self.assertEqual(self.client.post(reverse("licenses"), {"action": "upload"}).status_code, 410)
        self.assertEqual(self.client.get(reverse("license-file", args=[1])).status_code, 410)
        self.assertEqual(self.client.post(route, {"office_expires": timezone.localdate()}).status_code, 302)
        self.assertFalse(CredentialReview.objects.exists())
        self.assertEqual(self.client.post(route, {"office_confirm": "on",
                         "office_expires": timezone.localdate()}).status_code, 302)
        self.assertTrue(CredentialReview.objects.get().verified)
        self.assertFalse(LicenseFile.objects.exists())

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

    def test_archive_provider_keeps_history_and_disallows_reactivation(self):
        from .models import Appointment
        doctor = Account.objects.create_user("archive-doctor", role="doctor")
        clinic = Clinic.objects.create(doctor=doctor, daily_limit=3)
        patient = Account.objects.create_user("archive-patient")
        appointment = Appointment.objects.create(clinic=clinic, patient=patient, requested_date=timezone.localdate())
        route = reverse("provider-archive", args=[doctor.pk])
        self.assertEqual(self.client.post(route, {"confirm": "yes"}).status_code, 302)
        doctor.refresh_from_db()
        self.assertIsNone(doctor.archived_at)
        appointment.status = "completed"
        appointment.save(update_fields=["status"])
        self.assertEqual(self.client.post(route, {"confirm": "yes"}).status_code, 302)
        doctor.refresh_from_db()
        self.assertIsNotNone(doctor.archived_at)
        self.assertFalse(doctor.is_active)
        self.assertTrue(Appointment.objects.filter(pk=appointment.pk).exists())
        self.assertNotContains(self.client.get("/portal/admin/accounts?role=doctor"), doctor.username)
        doctor.set_portal_access(True)
        doctor.refresh_from_db()
        self.assertFalse(doctor.is_active)

    def test_archive_patient_requires_confirmation_and_closed_care(self):
        from .models import Appointment
        doctor = Account.objects.create_user("patient-archive-doctor", role="doctor")
        clinic = Clinic.objects.create(doctor=doctor, daily_limit=3)
        patient = Account.objects.create_user("patient-archive-fixture", full_name="Archive Patient")
        route = reverse("provider-archive", args=[patient.pk])
        appointment = Appointment.objects.create(clinic=clinic, patient=patient, requested_date=timezone.localdate())
        self.assertContains(self.client.get("/portal/admin/accounts?role=patient"), "حذف المراجع")
        self.assertEqual(self.client.post(route, {"confirm": "yes"}).status_code, 302)
        patient.refresh_from_db()
        self.assertTrue(patient.is_active)
        appointment.status = "completed"
        appointment.save(update_fields=["status"])
        self.assertEqual(self.client.post(route, {}).status_code, 302)
        patient.refresh_from_db()
        self.assertTrue(patient.is_active)
        self.assertEqual(self.client.post(route, {"confirm": "yes"}).status_code, 302)
        patient.refresh_from_db()
        self.assertFalse(patient.is_active)
        self.assertIsNotNone(patient.archived_at)
        self.assertTrue(Appointment.objects.filter(pk=appointment.pk).exists())
        self.assertNotContains(self.client.get("/portal/admin/accounts?role=patient"), "Archive Patient")
        patient.set_portal_access(True)
        patient.refresh_from_db()
        self.assertFalse(patient.is_active)

    def test_user_management_archive_and_lock(self):
        self.assertEqual(self.client.post(reverse("managers"), {"action": "unlock", "gate_code": self.gate_code}).status_code, 302)
        self.assertContains(self.client.post(reverse("managers"), self.data), "تفعيل المصادقة الثنائية")
        delegate = Account.objects.get(email=self.data["email"])
        route = reverse("manager", args=[delegate.pk])
        self.assertEqual(self.client.post(route, {"action": "archive", "confirm": "yes"}).status_code, 302)
        delegate.refresh_from_db()
        self.assertFalse(delegate.is_active)
        self.assertIsNotNone(delegate.archived_at)
        self.assertEqual(self.client.post(reverse("managers"), {"action": "lock"}).status_code, 302)
        self.assertContains(self.client.get(reverse("managers")), "رمز الدخول الإضافي")

    def test_archive_home_providers_and_empty_center(self):
        for index, kind in enumerate(("lab", "nurse_male", "nurse_female")):
            account = Account.objects.create_user("archive-home-" + str(index), role="home_service_provider")
            HomeProvider.objects.create(account=account, kind=kind)
            self.assertEqual(self.client.post(reverse("provider-archive", args=[account.pk]), {"confirm": "yes"}).status_code, 302)
            account.refresh_from_db()
            self.assertIsNotNone(account.archived_at)
            self.assertFalse(account.is_active)
        response = self.client.get("/v2/admin/home/providers")
        self.assertEqual(response.json()["results"], [])
        center = Account.objects.create_user("archive-center", role="medical_center")
        doctor = Account.objects.create_user("archive-center-doctor", role="center_doctor")
        Clinic.objects.create(doctor=doctor, center=center, daily_limit=3)
        route = reverse("provider-archive", args=[center.pk])
        self.assertEqual(self.client.post(route, {"confirm": "yes"}).status_code, 302)
        center.refresh_from_db()
        self.assertIsNone(center.archived_at)
        self.assertEqual(self.client.post(reverse("provider-archive", args=[doctor.pk]), {"confirm": "yes"}).status_code, 302)
        self.assertEqual(self.client.post(route, {"confirm": "yes"}).status_code, 302)
        center.refresh_from_db()
        self.assertIsNotNone(center.archived_at)

    def test_delegate_cannot_archive_provider_or_access_user_management(self):
        self.assertEqual(self.client.post(reverse("managers"), {"action": "unlock", "gate_code": self.gate_code}).status_code, 302)
        self.assertContains(self.client.post(reverse("managers"), self.data), "تفعيل المصادقة الثنائية")
        delegate = Account.objects.get(email=self.data["email"])
        browser = Client()
        self.authenticate(browser, delegate)
        doctor = Account.objects.create_user("untouchable-doctor", role="doctor")
        self.assertEqual(browser.post(reverse("provider-archive", args=[doctor.pk]), {"confirm": "yes"}).status_code, 403)
        self.assertEqual(browser.post(reverse("managers"), {"action": "unlock", "gate_code": self.gate_code}).status_code, 403)
        doctor.refresh_from_db()
        self.assertIsNone(doctor.archived_at)
