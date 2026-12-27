import json
import ssl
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


class DomainContractTests(SimpleTestCase):
    def setUp(self):
        self.now = datetime.fromisoformat("2026-12-01T23:45:00+03:00")
        self.data = {"kind":"doctor", "doctor_id":DOC, "requested_date":"2026-12-02"}

    def test_baghdad_day_and_normalization(self):
        from .contracts import BookingRequest
        request = BookingRequest.parse({**self.data, "notes":"  note  "}, self.now)
        self.assertEqual(request.notes, "note")
        self.assertEqual(request.day.isoformat(), "2026-12-02")
        self.assertEqual(BookingRequest.parse({**self.data, "requested_date":"2026-12-03"}, self.now).day.isoformat(), "2026-12-03")

    def test_invalid_inputs(self):
        from .contracts import BookingRequest
        for change in ({"notes":False},{"notes":0},{"notes":[]},{"notes":{}},{"kind":"unknown"},
                       {"center_id":CENTER},{"requested_date":"20261202"},{"requested_date":"2026-12-04"},
                       {"doctor_id":"invalid"},{"patient_id":UID}):
            with self.subTest(change=change), self.assertRaises(ValueError):
                BookingRequest.parse({**self.data, **change}, self.now)

    def test_decision_time_and_reason(self):
        from .contracts import BookingDecision
        base = {"kind":"doctor","appointment_id":DOC,"action":"confirm"}
        for at in ("2026-12-02T01:00:00","2026-12-01T23:00:00+03:00",None):
            with self.subTest(at=at), self.assertRaises(ValueError):
                BookingDecision.parse({**base,"appointment_at":at}, self.now)
        self.assertEqual(BookingDecision.parse({**base,"appointment_at":"2026-12-02T01:00:00+03:00"},self.now).action,"confirm")
        with self.assertRaises(ValueError):
            BookingDecision.parse({**base,"action":"reject","rejection_reason":"  "}, self.now)

    @patch("booking.views.upstream.authenticate", return_value=(UID,"patient"))
    @patch("booking.views.upstream.request")
    def test_invalid_inputs_never_reach_database(self, req, auth):
        body={**self.data,"requested_date":datetime.now(ZoneInfo("Asia/Baghdad")).date().isoformat(),"notes":False}
        result=self.client.post("/v1/bookings",json.dumps(body),content_type="application/json",**AUTH)
        self.assertEqual(result.status_code,400)
        req.assert_not_called()

    @patch("booking.views.upstream.authenticate")
    def test_duplicate_json_fields(self, auth):
        result=self.client.post("/v1/bookings",'{"kind":"doctor","kind":"center"}',content_type="application/json",**AUTH)
        self.assertEqual(result.status_code,400)
        auth.assert_not_called()

    @patch("booking.upstream.request", side_effect=[{"id":UID},[None]])
    def test_malformed_profile_denied(self, req):
        from .upstream import authenticate
        with self.assertRaises(ApiError) as err:
            authenticate("synthetic")
        self.assertEqual(err.exception.status,403)


class UpstreamTransportTests(SimpleTestCase):
    @patch("booking.upstream.config", return_value=("https://example.invalid", "public"))
    @patch("booking.upstream.build_opener")
    def test_transport_verifies_tls_and_disallows_redirects(self, build_opener, _config):
        from urllib.request import HTTPSHandler

        from .upstream import NoRedirect, request

        response = build_opener.return_value.open.return_value.__enter__.return_value
        response.read.return_value = b'{"success":true}'
        path = "/rest/v1/profiles?id=eq." + UID
        with patch("booking.upstream.HTTPSHandler", wraps=HTTPSHandler) as handler:
            self.assertEqual(request("synthetic", path), {"success": True})
            handler.assert_called_once()
            context = handler.call_args.kwargs["context"]
        redirect_handler, tls_handler = build_opener.call_args.args
        self.assertIsInstance(redirect_handler, NoRedirect)
        self.assertIsInstance(tls_handler, HTTPSHandler)
        self.assertIsNone(
            redirect_handler.redirect_request(None, None, 302, "", {}, "https://other.invalid")
        )
        self.assertEqual(context.verify_mode, ssl.CERT_REQUIRED)
        self.assertTrue(context.check_hostname)
        outgoing = build_opener.return_value.open.call_args.args[0]
        self.assertEqual(outgoing.full_url, "https://example.invalid" + path)
        self.assertEqual(outgoing.get_method(), "GET")
        self.assertEqual(build_opener.return_value.open.call_args.kwargs["timeout"], 8)

    @patch("booking.upstream.config", return_value=("https://example.invalid", "public"))
    @patch("booking.upstream.build_opener")
    def test_invalid_targets_and_methods_do_not_connect(self, build_opener, _config):
        from .upstream import request

        for path in (
            "//other.invalid/rest/v1/profiles",
            "https://other.invalid/rest/v1/profiles",
            "/rest/v1/../profiles",
            "/rest/v1/profiles?x=a\n",
            "/rest/v1/profiles#fragment",
        ):
            with self.subTest(path=path), self.assertRaises(ApiError) as error:
                request("synthetic", path)
            self.assertEqual(error.exception.status, 400)
        with self.assertRaises(ApiError) as error:
            request("synthetic", "/rest/v1/profiles", method="TRACE")
        self.assertEqual(error.exception.status, 400)
        build_opener.assert_not_called()
