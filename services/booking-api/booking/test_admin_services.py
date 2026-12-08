from unittest.mock import patch
from django.test import SimpleTestCase
from .tests import UID, DOC, AUTH


class AdminGatewayTests(SimpleTestCase):
    def post(self, action, data):
        return self.client.post(
            "/v1/admin/actions",
            {"action": action, "data": data},
            content_type="application/json",
            **AUTH,
        )

    @patch("booking.views.upstream.authenticate", return_value=(UID, "patient"))
    @patch("booking.admin_services.upstream.request")
    def test_patient_denied(self, req, auth):
        self.assertEqual(
            self.post("admin_get_profile_phones", {"p_profile_ids": [DOC]}).status_code, 403
        )
        req.assert_not_called()

    @patch("booking.views.upstream.authenticate", return_value=(UID, "admin"))
    @patch("booking.admin_services.upstream.request", return_value=False)
    def test_database_admin_check_required(self, req, auth):
        self.assertEqual(
            self.post("admin_get_profile_phones", {"p_profile_ids": [DOC]}).status_code, 403
        )
        self.assertEqual(req.call_count, 1)

    @patch("booking.views.upstream.authenticate", return_value=(UID, "admin"))
    @patch("booking.admin_services.upstream.request", side_effect=[True, []])
    def test_phone_lookup_caller_scoped(self, req, auth):
        result = self.post("admin_get_profile_phones", {"p_profile_ids": [DOC]})
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json(), {"success": True, "data": []})
        self.assertEqual(
            req.call_args.args,
            ("a.b.c", "/rest/v1/rpc/admin_get_profile_phones", "POST", {"p_profile_ids": [DOC]}),
        )

    @patch("booking.views.upstream.authenticate", return_value=(UID, "admin"))
    @patch("booking.admin_services.upstream.request")
    def test_invalid_actions_rejected(self, req, auth):
        self.assertEqual(self.post("arbitrary_rpc", {}).status_code, 400)
        self.assertEqual(
            self.post(
                "admin_set_representative_status", {"p_profile_id": DOC, "p_status": "admin"}
            ).status_code,
            400,
        )
        req.assert_not_called()
