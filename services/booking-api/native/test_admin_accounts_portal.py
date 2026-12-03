from django.core import mail
from django.core.cache import cache
from django.test import Client, TestCase

from .models import Account, Membership


class AdminAccountsPortalTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.admin = Account.objects.create_user("synthetic-admin", role="admin")
        cls.patient = Account.objects.create_user("synthetic-patient")
        cls.center = Account.objects.create_user("synthetic-center", role="medical_center")

    def setUp(self):
        cache.clear()
        self.client = Client(enforce_csrf_checks=True)

    def post_form(self, path, **fields):
        self.client.get(path, secure=True)
        return self.client.post(path, {"csrfmiddlewaretoken": self.client.cookies["csrftoken"].value, **fields},
                                secure=True, HTTP_ORIGIN="https://testserver")

    def test_admin_invites_center_doctor_and_recipient_activates(self):
        self.client.force_login(self.admin)
        self.assertContains(self.client.get("/admin.html"), "/portal/admin/accounts")
        with self.captureOnCommitCallbacks(execute=True):
            response = self.post_form("/portal/admin/accounts", role="center_doctor",
                                      center=str(self.center.pk), email="synthetic-doctor@stage.invalid",
                                      full_name="Synthetic Doctor", governorate="Najaf", daily_limit="5")
        self.assertEqual(response.status_code, 302)
        doctor = Account.objects.get(username="synthetic-doctor@stage.invalid")
        self.assertFalse(doctor.is_active)
        self.assertEqual(doctor.clinic.center_id, self.center.pk)
        message = mail.outbox[-1]
        self.assertEqual(message.to, [doctor.email])
        self.assertIn(f"/portal/activate?account={doctor.pk}", message.body)
        token = message.body.strip().split()[-1]
        self.client.logout()
        password = "Synthetic-Invitation-Identity-456!"
        result = self.post_form("/portal/activate", account_id=doctor.pk, token=token,
                                password=password, confirmation=password)
        self.assertEqual(result.status_code, 302)
        doctor.refresh_from_db()
        self.assertTrue(doctor.is_active)
        self.assertTrue(doctor.check_password(password))
        self.assertEqual(self.post_form("/portal/activate", account_id=doctor.pk, token=token,
                                        password=password, confirmation=password).status_code, 400)

    def test_admin_subscription_edit_and_nonadmin_access_rejected(self):
        path = f"/portal/admin/membership/{self.center.pk}"
        self.client.force_login(self.patient)
        self.client.get("/", secure=True)
        self.assertEqual(self.client.get("/portal/admin/accounts").status_code, 403)
        self.assertEqual(self.post_form(path, starts="2026-12-01", ends="2026-12-20").status_code, 403)
        self.assertFalse(Membership.objects.exists())
        self.client.force_login(self.admin)
        self.assertEqual(self.post_form(path, starts="2026-12-20", ends="2026-12-01").status_code, 400)
        self.assertEqual(self.post_form(path, starts="2026-12-01", ends="2026-12-20").status_code, 302)
        self.assertEqual(Membership.objects.get(account=self.center).ends.isoformat(), "2026-12-20")
        self.assertEqual(self.client.get(f"/portal/admin/membership/{self.patient.pk}").status_code, 404)
