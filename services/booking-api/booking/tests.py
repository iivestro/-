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
        self.body = {
            "kind": "doctor",
            "doctor_id": DOC,
            "requested_date": datetime.now(ZoneInfo("Asia/Baghdad")).date().isoformat(),
            "notes": "  synthetic  ",
        }

    def post(self, body=None, path="/v1/bookings", **headers):
        return self.client.post(
            path,
            json.dumps(self.body if body is None else body),
            content_type="application/json",
            **headers,
        )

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
        self.assertEqual(
            self.post({**self.body, "kind": "center", "center_id": CENTER}, **AUTH).status_code, 200
        )
        self.assertEqual(req.call_args.args[3]["patient_id"], UID)
        self.assertEqual(req.call_args.args[3]["status"], "pending")

    @patch("booking.views.upstream.authenticate", return_value=(UID, "patient"))
    @patch("booking.views.upstream.request", return_value=False)
    def test_rate_limit(self, req, auth):
        self.assertEqual(self.post(**AUTH).status_code, 429)
        self.assertEqual(req.call_count, 1)

    @patch("booking.views.upstream.authenticate", return_value=(UID, "patient"))
    @patch(
        "booking.views.upstream.request", side_effect=[True, ApiError(503, "upstream_unavailable")]
    )
    def test_no_retry_after_uncertain_write(self, req, auth):
        self.assertEqual(self.post(**AUTH).status_code, 503)
        self.assertEqual(req.call_count, 2)

    @patch("booking.views.upstream.authenticate", return_value=(UID, "doctor"))
    @patch("booking.views.upstream.request", return_value={"success": True})
    def test_reject_decision(self, req, auth):
        result = self.post(
            {
                "kind": "doctor",
                "appointment_id": DOC,
                "action": "reject",
                "rejection_reason": "synthetic",
            },
            path="/v1/bookings/decision",
            **AUTH,
        )
        self.assertEqual(result.status_code, 200)
        self.assertEqual(req.call_args.args[1], "/rest/v1/rpc/doctor_decide_appointment")

    @patch("booking.views.upstream.authenticate", return_value=(UID, "patient"))
    @patch("booking.views.upstream.request")
    def test_patient_cannot_confirm(self, req, auth):
        result = self.post(
            {"kind": "doctor", "appointment_id": DOC, "action": "confirm"},
            path="/v1/bookings/decision",
            **AUTH,
        )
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
        self.data = {"kind": "doctor", "doctor_id": DOC, "requested_date": "2026-12-02"}

    def test_baghdad_day_and_normalization(self):
        from .contracts import BookingRequest

        request = BookingRequest.parse({**self.data, "notes": "  note  "}, self.now)
        self.assertEqual(request.notes, "note")
        self.assertEqual(request.day.isoformat(), "2026-12-02")

    def test_invalid_inputs(self):
        from .contracts import BookingRequest

        for change in (
            {"notes": False},
            {"notes": 0},
            {"notes": []},
            {"notes": {}},
            {"kind": "unknown"},
            {"center_id": CENTER},
            {"requested_date": "20261202"},
            {"requested_date": "2026-12-03"},
            {"doctor_id": "invalid"},
            {"patient_id": UID},
        ):
            with self.subTest(change=change), self.assertRaises(ValueError):
                BookingRequest.parse({**self.data, **change}, self.now)

    def test_decision_time_and_reason(self):
        from .contracts import BookingDecision

        base = {"kind": "doctor", "appointment_id": DOC, "action": "confirm"}
        for at in ("2026-12-02T01:00:00", "2026-12-01T23:00:00+03:00", None):
            with self.subTest(at=at), self.assertRaises(ValueError):
                BookingDecision.parse({**base, "appointment_at": at}, self.now)
        self.assertEqual(
            BookingDecision.parse(
                {**base, "appointment_at": "2026-12-02T01:00:00+03:00"}, self.now
            ).action,
            "confirm",
        )
        with self.assertRaises(ValueError):
            BookingDecision.parse({**base, "action": "reject", "rejection_reason": "  "}, self.now)

    @patch("booking.views.upstream.authenticate", return_value=(UID, "patient"))
    @patch("booking.views.upstream.request")
    def test_invalid_inputs_never_reach_database(self, req, auth):
        body = {
            **self.data,
            "requested_date": datetime.now(ZoneInfo("Asia/Baghdad")).date().isoformat(),
            "notes": False,
        }
        result = self.client.post(
            "/v1/bookings", json.dumps(body), content_type="application/json", **AUTH
        )
        self.assertEqual(result.status_code, 400)
        req.assert_not_called()

    @patch("booking.views.upstream.authenticate")
    def test_duplicate_json_fields(self, auth):
        result = self.client.post(
            "/v1/bookings",
            '{"kind":"doctor","kind":"center"}',
            content_type="application/json",
            **AUTH,
        )
        self.assertEqual(result.status_code, 400)
        auth.assert_not_called()

    @patch("booking.upstream.request", side_effect=[{"id": UID}, [None]])
    def test_malformed_profile_denied(self, req):
        from .upstream import authenticate

        with self.assertRaises(ApiError) as err:
            authenticate("synthetic")
        self.assertEqual(err.exception.status, 403)


class UpstreamTransportTests(SimpleTestCase):
    @patch("booking.upstream.config", return_value=("https://example.invalid", "public"))
    @patch("booking.upstream.HTTPSConnectionPool")
    def test_transport_pins_authority_and_rejects_redirects(self, connection, _config):
        from .upstream import request

        response = connection.return_value.request.return_value
        response.status = 200
        response.read.return_value = b'{"success":true}'
        path = "/rest/v1/profiles?id=eq." + UID
        self.assertEqual(request("synthetic", path), {"success": True})
        self.assertEqual(connection.call_args.args, ("example.invalid",))
        self.assertEqual(connection.call_args.kwargs["cert_reqs"], ssl.CERT_REQUIRED)
        context = connection.call_args.kwargs["ssl_context"]
        self.assertEqual(context.verify_mode, ssl.CERT_REQUIRED)
        self.assertTrue(context.check_hostname)
        self.assertEqual(connection.call_args.kwargs["assert_hostname"], "example.invalid")
        self.assertEqual(connection.call_args.kwargs["timeout"], 8)
        connection.return_value.request.assert_called_once()
        self.assertEqual(connection.return_value.request.call_args.args, ("GET", path))
        self.assertIs(connection.return_value.request.call_args.kwargs["redirect"], False)
        self.assertIs(connection.return_value.request.call_args.kwargs["retries"], False)
        connection.return_value.close.assert_called_once()
        response.status = 302
        with self.assertRaises(ApiError) as error:
            request("synthetic", path)
        self.assertEqual(error.exception.status, 503)

    @patch("booking.upstream.config", return_value=("https://example.invalid", "public"))
    @patch("booking.upstream.HTTPSConnectionPool")
    def test_invalid_targets_never_connect(self, connection, _config):
        from .upstream import request

        for path in (
            "//example.invalid/rest/v1/profiles",
            "https://example.invalid/rest/v1/profiles",
            "/rest/v1/../profiles",
            "/rest/v1/profiles?x=a\n",
            "/rest/v1/profiles#fragment",
        ):
            with self.subTest(path=path), self.assertRaises(ApiError):
                request("synthetic", path)
        connection.assert_not_called()
