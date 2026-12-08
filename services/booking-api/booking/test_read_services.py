from unittest.mock import patch
from django.test import SimpleTestCase
from .tests import UID, DOC, AUTH


class ReadGatewayTests(SimpleTestCase):
    def post(self, path, data):
        return self.client.post("/v1/read/" + path, data, content_type="application/json", **AUTH)

    @patch("booking.views.upstream.authenticate", return_value=(UID, "patient"))
    @patch("booking.read_services.upstream.request", return_value=[])
    def test_schedules(self, req, auth):
        for kind, table, col in [
            ("doctor", "doctor_schedules", "doctor_id"),
            ("center", "center_doctor_schedules", "center_doctor_id"),
        ]:
            r = self.post("schedules", {"kind": kind, "doctor_id": DOC})
            self.assertEqual(r.status_code, 200)
            self.assertIn("/rest/v1/" + table + "?", req.call_args.args[1])
            self.assertIn(col + "=eq." + DOC, req.call_args.args[1])
        self.assertEqual(
            self.post("schedules", {"kind": "doctor", "doctor_id": "wrong"}).status_code, 400
        )
        self.assertEqual(req.call_count, 2)

    @patch("booking.views.upstream.authenticate", return_value=(UID, "patient"))
    @patch("booking.read_services.upstream.request")
    def test_patient_denied_doctor_dashboard(self, req, auth):
        self.assertEqual(self.post("appointments", {"kind": "doctor"}).status_code, 403)
        req.assert_not_called()

    @patch("booking.views.upstream.authenticate", return_value=(UID, "medical_center"))
    @patch("booking.read_services.upstream.request", return_value=[])
    def test_center_scope(self, req, auth):
        self.assertEqual(self.post("appointments", {"kind": "doctor"}).status_code, 403)
        self.assertEqual(self.post("appointments", {"kind": "center"}).status_code, 200)
        self.assertEqual(
            req.call_args.args,
            ("a.b.c", "/rest/v1/rpc/center_appointment_dashboard_data", "POST", {}),
        )

    @patch("booking.views.upstream.authenticate", return_value=(UID, "doctor"))
    @patch("booking.read_services.upstream.request", return_value=[])
    def test_doctor_scope(self, req, auth):
        self.assertEqual(
            self.post("appointments", {"kind": "doctor", "patient_id": UID}).status_code, 400
        )
        self.assertEqual(self.post("appointments", {"kind": "doctor"}).status_code, 200)
        self.assertEqual(
            req.call_args.args[1], "/rest/v1/rpc/independent_doctor_appointment_dashboard_data"
        )

    @patch("booking.views.upstream.authenticate", return_value=(UID, "patient"))
    @patch("booking.read_services.upstream.request", return_value=[{"unexpected": True}])
    def test_invalid_upstream(self, req, auth):
        self.assertEqual(
            self.post("schedules", {"kind": "doctor", "doctor_id": DOC}).status_code, 503
        )
