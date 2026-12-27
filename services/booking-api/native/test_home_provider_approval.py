from secrets import token_urlsafe

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from .directory import available
from .models import Account, CredentialReview, HomeProvider


@override_settings(HADER_REQUIRE_PROVIDER_CREDENTIALS=True, HADER_ADMIN_MFA_REQUIRED=False)
class HomeProviderApprovalTests(TestCase):
    def test_lab_and_nurse_activation_requires_review_and_persists(self):
        admin = Account.objects.create_user("home-approval-admin", role="admin")
        patient = Account.objects.create_user("home-approval-patient", role="patient")
        client = APIClient()
        for kind, category in (("lab", "laboratory"), ("nurse_male", "nursing"),
                               ("nurse_female", "nursing")):
            with self.subTest(kind=kind):
                account = Account.objects.create_user(
                    f"{kind}-approval@example.invalid", password=token_urlsafe(32),
                    role="home_service_provider", is_active=False,
                )
                HomeProvider.objects.create(account=account, kind=kind)
                route = f"/v2/admin/home/providers/{account.pk}"
                client.force_authenticate(patient)
                self.assertEqual(client.patch(route, {"approved": True}, format="json").status_code, 403)
                client.force_authenticate(admin)
                self.assertEqual(client.patch(route, {"approved": True}, format="json").status_code, 409)
                account.refresh_from_db()
                self.assertFalse(account.is_active)
                CredentialReview.objects.create(
                    provider=account, reviewer=admin, verified=True,
                    expires=timezone.localdate(), authority="fixture", reference=f"fixture-{kind}",
                )
                self.assertEqual(client.patch(route, {"approved": True}, format="json").status_code, 204)
                account.refresh_from_db()
                self.assertTrue(account.is_active)
                self.assertTrue(Account.objects.filter(available(""), pk=account.pk).exists())
                listing = client.get("/v2/admin/home/providers", {"kind": category})
                self.assertEqual(listing.status_code, 200)
                row = next(row for row in listing.json()["results"] if row["account_id"] == str(account.pk))
                self.assertTrue(row["approved"])
                self.assertEqual(client.patch(route, {"approved": False}, format="json").status_code, 204)
                account.refresh_from_db()
                self.assertFalse(account.is_active)
                self.assertFalse(Account.objects.filter(available(""), pk=account.pk).exists())
