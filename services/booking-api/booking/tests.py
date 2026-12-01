import json
from datetime import datetime
from unittest.mock import patch
from zoneinfo import ZoneInfo
from django.test import SimpleTestCase
from .upstream import ApiError

UID = "12345678-1234-1234-1234-123456789abc"
DOC = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
CENTER = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"
AUTH = {"HTTP_AUTHORIZATION": "Bearer a.b.c"}


class BookingTests(SimpleTestCase):
    def setUp(self):
        self.body = {"kind": "doctor", "doctor_id": DOC,
                     "requested_date": datetime.now(ZoneInfo("Asia/Baghdad")).date().isoformat(),
                     "notes": "  synthetic  "}

    def post(self, body=None, path="/v1/bookings", **headers):
        return self.client.post(path, json.dumps(self.body if body is None else body),
                                content_type="application/json", **headers)

    def test_missing_auth(self):
        self.assertEqual(self.post().status_code, 401)

    def test_disallowed_origin(self):
        self.assertEqual(self.post(HTTP_ORIGIN="https://invalid.example", **AUTH).status_code, 403)

    @patch("booking.views.upstream.authenticate", return_value=(UID, "doctor"))
    def test_non_patient_denied(self, auth):
        self.assertEqual(self.post(**AUTH).status_code, 403)

    @patch("booking.views.upstream.authenticate", return_value=(UID, "patient"))
    def test_forged_identity_denied(self, auth):
        self.assertEqual(self.post({**self.body, "patient_id": DOC}, **AUTH).status_code, 400)

    @patch("booking.views.upstream.authenticate", return_value=(UID, "patient"))
    @patch("booking.views.upstream.request", side_effect=[True, {"success": True}])
    def test_doctor_booking(self, req, auth):
        result = self.post(HTTP_ORIGIN="https://iivestro.github.io", **AUTH)
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result["Cache-Control"], "no-store")
        self.assertEqual(req.call_args.args[1], "/rest/v1/rpc/patient_request_doctor_appointment")
        self.assertEqual(req.call_args.args[3]["p_notes"], "synthetic")

    @patch("booking.views.upstream.authenticate", return_value=(UID, "patient"))
    @patch("booking.views.upstream.request", side_effect=[True, None])
    def test_center_booking(self, req, auth):
        self.assertEqual(self.post({**self.body, "kind": "center", "center_id": CENTER}, **AUTH).status_code, 200)
        self.assertEqual(req.call_args.args[3]["patient_id"], UID)
        self.assertEqual(req.call_args.args[3]["status"], "pending")

    @patch("booking.views.upstream.authenticate", return_value=(UID, "patient"))
    @patch("booking.views.upstream.request", return_value=False)
    def test_rate_limit(self, req, auth):
        self.assertEqual(self.post(**AUTH).status_code, 429)
        self.assertEqual(req.call_count, 1)

    @patch("booking.views.upstream.authenticate", return_value=(UID, "patient"))
    @patch("booking.views.upstream.request", side_effect=[True, ApiError(503, "upstream_unavailable")])
    def test_no_retry_after_uncertain_write(self, req, auth):
        self.assertEqual(self.post(**AUTH).status_code, 503)
        self.assertEqual(req.call_count, 2)

    @patch("booking.views.upstream.authenticate", return_value=(UID, "doctor"))
    @patch("booking.views.upstream.request", return_value={"success": True})
    def test_reject_decision(self, req, auth):
        result = self.post({"kind": "doctor", "appointment_id": DOC, "action": "reject", "rejection_reason": "synthetic"}, path="/v1/bookings/decision", **AUTH)
        self.assertEqual(result.status_code, 200)
        self.assertEqual(req.call_args.args[1], "/rest/v1/rpc/doctor_decide_appointment")

    @patch("booking.views.upstream.authenticate", return_value=(UID, "patient"))
    @patch("booking.views.upstream.request")
    def test_patient_cannot_confirm(self, req, auth):
        result = self.post({"kind": "doctor", "appointment_id": DOC, "action": "confirm"}, path="/v1/bookings/decision", **AUTH)
        self.assertEqual(result.status_code, 403)
        req.assert_not_called()

    @patch("booking.views.upstream.authenticate", side_effect=ApiError(401, "unauthorized"))
    def test_expired_session(self, auth):
        self.assertEqual(self.post(**AUTH).status_code, 401)

    def test_health(self):
        self.assertEqual(self.client.get("/health").status_code, 200)
