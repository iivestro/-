from secrets import token_urlsafe
import json
from uuid import uuid4

from django.core.cache import cache
from django.test import TestCase

from .models import Account

_FIXTURE_CREDENTIAL_1 = "FixtureA1!" + token_urlsafe(24)


class SecurityAuditTests(TestCase):
    def setUp(self):
        cache.clear()
        self.admin = Account.objects.create_user("audit-admin", role="admin")
        self.patient = Account.objects.create_user("audit-patient", password=_FIXTURE_CREDENTIAL_1)

    def event(self, records):
        self.assertEqual(len(records), 1)
        return json.loads(records[0].getMessage())

    def test_private_file_audit_has_actor_without_target_identifier(self):
        self.client.force_login(self.patient)
        target = uuid4()
        with self.assertLogs("hader.security_audit", level="INFO") as logs:
            response = self.client.get(
                f"/v2/medical/records/{target}?personal=fixture-not-for-logs"
            )
        event = self.event(logs.records)
        raw = logs.records[0].getMessage()
        self.assertEqual(response.status_code, 404)
        self.assertEqual(event["event"], "private_file")
        self.assertEqual(event["actor_id"], str(self.patient.pk))
        self.assertEqual(event["request_id"], response["X-Hader-Request-ID"])
        self.assertNotIn(str(target), raw)
        self.assertNotIn("fixture-not-for-logs", raw)

    def test_session_and_admin_events_exclude_sensitive_form_fields(self):
        with self.assertLogs("hader.security_audit", level="INFO") as logs:
            res = self.client.post(
                "/v2/session",
                {"identifier": self.patient.username, "password": _FIXTURE_CREDENTIAL_1},
                content_type="application/json",
            )
        event = self.event(logs.records)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(event["actor_role"], "patient")
        self.assertNotIn("Synthetic-Session-302", logs.records[0].getMessage())
        self.client.force_login(self.admin)
        with self.assertLogs("hader.security_audit", level="INFO") as logs:
            res = self.client.post(
                "/v2/admin/invitations",
                {"email": "private@fixture.invalid"},
                content_type="application/json",
            )
        event = self.event(logs.records)
        self.assertEqual(res.status_code, 400)
        self.assertEqual(event["event"], "administration")
        self.assertEqual(event["actor_role"], "admin")
        self.assertNotIn("private@fixture.invalid", logs.records[0].getMessage())

    def test_generic_html_login_is_audited_without_credentials(self):
        with self.assertLogs("hader.security_audit", level="INFO") as logs:
            res = self.client.post(
                "/portal/login",
                {"identifier": self.patient.username, "password": _FIXTURE_CREDENTIAL_1},
            )
        event = self.event(logs.records)
        self.assertEqual(res.status_code, 302)
        self.assertEqual(event["event"], "authentication")
        self.assertEqual(event["actor_id"], str(self.patient.pk))
        self.assertNotIn(_FIXTURE_CREDENTIAL_1, logs.records[0].getMessage())

    def test_medical_history_access_is_audited_without_content(self):
        self.client.force_login(self.patient)
        with self.assertLogs("hader.security_audit", level="INFO") as logs:
            res = self.client.put(
                "/v2/medical/history",
                {"chronic_conditions": "private-fixture-history", "current_complaints": ""},
                content_type="application/json",
            )
        event = self.event(logs.records)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(event["event"], "medical_history")
        self.assertEqual(event["actor_id"], str(self.patient.pk))
        self.assertNotIn("private-fixture-history", logs.records[0].getMessage())
