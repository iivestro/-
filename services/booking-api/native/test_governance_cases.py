from django.contrib.auth.models import Permission
from django.db import DatabaseError, transaction
from django.test import Client, TestCase, override_settings

from .models import Account, GovernanceCase, GovernanceEvent


@override_settings(HADER_MOBILE_ADMIN_ONLY=True, HADER_NATIVE_ONBOARDING_ONLY=True)
class GovernanceCasesTests(TestCase):
    route = "/portal/admin/compliance/cases"

    def test_only_reviewers_can_transition_and_entries_are_append_only(self):
        client = Client(REMOTE_ADDR="192.0.2.166")
        self.assertEqual(client.get(self.route).status_code, 403)
        patient = Account.objects.create_user("fixture-case-patient")
        client.force_login(patient)
        self.assertEqual(client.get(self.route).status_code, 403)
        operator = Account.objects.create_user("fixture-case-operator", role="admin")
        client.force_login(operator)
        self.assertEqual(client.post(self.route, {"action": "open", "kind": "disclosure"}).status_code, 302)
        case = GovernanceCase.objects.get()
        change = {"action": "transition", "case": case.pk}
        self.assertEqual(client.post(self.route, {**change, "state": "review"}).status_code, 403)
        reviewer = Account.objects.create_user("fixture-case-reviewer", role="admin")
        reviewer.user_permissions.add(Permission.objects.get(codename="review_governancecase"))
        client.force_login(reviewer)
        self.assertEqual(client.post(self.route, {**change, "state": "closed"}).status_code, 409)
        self.assertEqual(client.post(self.route, {**change, "state": "review"}).status_code, 302)
        self.assertEqual(client.post(self.route, {**change, "state": "closed"}).status_code, 302)
        self.assertEqual(client.post(self.route, {**change, "state": "closed"}).status_code, 409)
        self.assertEqual(list(GovernanceEvent.objects.order_by("pk").values_list("actor", "state")), [
            (operator.pk, "open"), (reviewer.pk, "review"), (reviewer.pk, "closed"),
        ])
        with self.assertRaises(DatabaseError), transaction.atomic():
            GovernanceEvent.objects.filter(case=case).update(state="open")
        with self.assertRaises(DatabaseError), transaction.atomic():
            GovernanceEvent.objects.filter(case=case).delete()
        self.assertContains(client.get(self.route), "مغلق")
