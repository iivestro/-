import json
from unittest.mock import patch
from django.test import SimpleTestCase
from .upstream import ApiError

UID = "12345678-1234-1234-1234-123456789abc"
ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
AUTH = {"HTTP_AUTHORIZATION": "Bearer a.b.c"}


class VisitServiceTests(SimpleTestCase):
    def post(self, action, data, role="patient", result=None):
        with (
            patch("booking.views.upstream.authenticate", return_value=(UID, role)),
            patch("booking.visit_services.upstream.request", return_value=result) as req,
        ):
            response = self.client.post(
                "/v1/visit-services",
                json.dumps({"action": action, "data": data}),
                content_type="application/json",
                **AUTH,
            )
            return response, req

    def test_all_existing_actions(self):
        examples = [
            ("support_list", {}, "patient", []),
            (
                "support_create",
                {"subject": " issue ", "body": " description "},
                "patient",
                {"id": ID},
            ),
            ("support_reply", {"id": ID, "reply": "done"}, "admin", {"id": ID}),
            ("queue_bookings", {}, "doctor", []),
            ("queue_checkin", {"booking_id": ID, "kind": "center"}, "medical_center", {"id": ID}),
            ("queue_my", {}, "patient", []),
            ("queue_provider", {}, "medical_center", []),
            ("queue_update", {"id": ID, "state": "called"}, "doctor", {"id": ID}),
            ("nearby", {"latitude": 32, "longitude": 44}, "patient", []),
            (
                "geo_set",
                {"kind": "center", "provider_id": ID, "latitude": 32, "longitude": 44},
                "admin",
                {"id": ID},
            ),
            ("geo_providers", {}, "admin", []),
            ("visit_reminders", {}, "patient", []),
            ("visit_notifications", {}, "representative", []),
        ]
        for action, data, role, result in examples:
            with self.subTest(action=action):
                r, req = self.post(action, data, role, result)
                self.assertEqual(r.status_code, 200)
                self.assertEqual(r.json(), {"success": True, "data": result})
                self.assertEqual(r["Cache-Control"], "no-store")
                req.assert_called_once()
                self.assertEqual(
                    req.call_args.args[:3], ("a.b.c", "/rest/v1/rpc/patient_visit_action", "POST")
                )

    def test_role_boundaries(self):
        for action, data, role in [
            ("support_reply", {"id": ID, "reply": "done"}, "patient"),
            ("queue_my", {}, "doctor"),
            ("queue_provider", {}, "patient"),
            ("queue_checkin", {"kind": "center", "booking_id": ID}, "doctor"),
            ("geo_providers", {}, "representative"),
            ("nearby", {"latitude": 32, "longitude": 44}, "admin"),
        ]:
            with self.subTest(action=action, role=role):
                r, req = self.post(action, data, role)
                self.assertEqual(r.status_code, 403)
                req.assert_not_called()

    def test_invalid_values_before_upstream(self):
        for action, data, role in [
            ("unknown", {}, "admin"),
            ("support_list", {"user_id": ID}, "patient"),
            ("support_create", {"subject": "ab", "body": "description"}, "patient"),
            ("support_create", {"subject": "abc", "body": True}, "patient"),
            ("queue_update", {"id": "not-id", "state": "called"}, "doctor"),
            ("queue_update", {"id": ID, "state": "waiting"}, "doctor"),
            ("nearby", {"latitude": True, "longitude": 44}, "patient"),
            ("nearby", {"latitude": 91, "longitude": 44}, "patient"),
            ("nearby", {"latitude": 32, "longitude": 181}, "patient"),
        ]:
            with self.subTest(action=action, data=data):
                r, req = self.post(action, data, role)
                self.assertEqual(r.status_code, 400)
                req.assert_not_called()

    def test_upstream_shape_fails_closed(self):
        r, req = self.post("queue_my", {}, "patient", {"unexpected": True})
        self.assertEqual(r.status_code, 503)
        req.assert_called_once()

    @patch("booking.views.upstream.authenticate", return_value=(UID, "patient"))
    @patch(
        "booking.visit_services.upstream.request", side_effect=ApiError(503, "upstream_unavailable")
    )
    def test_uncertain_write_not_retried(self, req, auth):
        r = self.client.post(
            "/v1/visit-services",
            json.dumps({"action": "support_create", "data": {"subject": "test", "body": "test"}}),
            content_type="application/json",
            **AUTH,
        )
        self.assertEqual(r.status_code, 503)
        req.assert_called_once()

    def test_missing_auth(self):
        r = self.client.post(
            "/v1/visit-services", '{"action":"queue_my","data":{}}', content_type="application/json"
        )
        self.assertEqual(r.status_code, 401)

    @patch("booking.views.upstream.authenticate", return_value=(UID, "patient"))
    @patch(
        "booking.visit_services.upstream.request",
        return_value=[
            {
                "id": ID,
                "kind": "laboratory",
                "display_name": "Synthetic",
                "gender": None,
                "governorate": "Najaf",
                "private_extra": "not returned",
            }
        ],
    )
    def test_home_directory_minimum_fields(self, req, auth):
        r = self.client.post(
            "/v1/home-services/directory", "{}", content_type="application/json", **AUTH
        )
        self.assertEqual(r.status_code, 200)
        self.assertEqual(
            set(r.json()["data"][0]), {"id", "kind", "display_name", "gender", "governorate"}
        )
        req.assert_called_once_with("a.b.c", "/rest/v1/rpc/home_service_directory", "POST", {})

    @patch("booking.views.upstream.authenticate", return_value=(UID, "doctor"))
    @patch("booking.visit_services.upstream.request")
    def test_home_directory_denies_other_roles(self, req, auth):
        r = self.client.post(
            "/v1/home-services/directory", "{}", content_type="application/json", **AUTH
        )
        self.assertEqual(r.status_code, 403)
        req.assert_not_called()
