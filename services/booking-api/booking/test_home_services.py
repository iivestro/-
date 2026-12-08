import json
from datetime import datetime, timedelta
from unittest.mock import patch
from django.test import SimpleTestCase
from .contracts import BAGHDAD
from .upstream import ApiError, authenticate_provider

UID = "12345678-1234-1234-1234-123456789abc"
ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
AUTH = {"HTTP_AUTHORIZATION": "Bearer a.b.c"}


class HomeServiceTests(SimpleTestCase):
    def call(
        self, action, data, role="patient", result=None, provider=False, environment="production"
    ):
        auth = "authenticate_provider" if provider else "authenticate"
        path = "/v1/home-services/" + ("provider" if provider else "patient")
        with (
            patch("booking.views.upstream." + auth, return_value=(UID, role)),
            patch("booking.home_services.upstream.request", return_value=result) as req,
            patch.dict("os.environ", {"HADER_ENVIRONMENT": environment}),
        ):
            r = self.client.post(
                path,
                json.dumps({"action": action, "data": data}),
                content_type="application/json",
                **AUTH,
            )
            return r, req

    def booking(self):
        return {
            "p_provider": ID,
            "p_description": "synthetic",
            "p_lat": None,
            "p_lon": None,
            "p_address": "synthetic",
            "p_contact_phone": "07000000000",
        }

    def test_booking_and_contact_contract(self):
        r, req = self.call("home_service_book_location", self.booking(), result=ID)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["data"], ID)
        self.assertEqual(req.call_args.args[3]["p_contact_phone"], "07000000000")

    def test_booking_fields(self):
        for change in (
            {"p_contact_phone": "invalid"},
            {"p_lat": 32},
            {"p_lat": True, "p_lon": 44},
            {"p_lat": 91, "p_lon": 44},
            {"p_address": ""},
            {"patient_id": ID},
            {"p_provider": "invalid"},
        ):
            r, req = self.call("home_service_book_location", {**self.booking(), **change})
            self.assertEqual(r.status_code, 400)
            req.assert_not_called()

    def test_patient_operations(self):
        for action, data, result in [
            ("home_service_accept", {"p_request": ID, "p_lat": 32, "p_lon": 44}, None),
            ("home_service_accept_saved", {"p_request": ID}, None),
            ("home_service_patient_queue_positions", {}, []),
        ]:
            r, req = self.call(action, data, result=result)
            self.assertEqual(r.status_code, 200)
            req.assert_called_once()

    def test_provider_operations(self):
        for action, data, result in [
            ("home_service_provider_requests_v2", {}, []),
            ("home_service_publish_results", {"p_request": ID}, None),
            (
                "home_service_progress",
                {"p_request": ID, "p_status": "en_route", "p_price": None, "p_time": None},
                None,
            ),
            (
                "home_service_progress",
                {
                    "p_request": ID,
                    "p_status": "quoted",
                    "p_price": 1000,
                    "p_time": (datetime.now(BAGHDAD) + timedelta(minutes=5)).isoformat(),
                },
                None,
            ),
        ]:
            r, req = self.call(
                action, data, role="home_service_provider", result=result, provider=True
            )
            self.assertEqual(r.status_code, 200)
            req.assert_called_once()

    def test_provider_denied_and_invalid_price(self):
        data = {"p_request": ID, "p_status": "quoted", "p_price": True, "p_time": "12:00"}
        r, req = self.call("home_service_progress", data, role="staff", provider=True)
        self.assertEqual(r.status_code, 400)
        req.assert_not_called()
        r, req = self.call("home_service_provider_requests_v2", {}, role="patient", provider=True)
        self.assertEqual(r.status_code, 403)
        req.assert_not_called()

    def test_schema_difference_fails_closed(self):
        r, req = self.call("home_service_book_location", self.booking(), environment="staging")
        self.assertEqual(r.status_code, 503)
        self.assertEqual(r.json()["error"], "schema_parity_required")
        req.assert_not_called()

    def test_legacy_provider_requires_actual_approval(self):
        for status, approved, allowed in [
            ("pending", True, True),
            ("approved", True, True),
            ("suspended", True, False),
            ("pending", False, False),
        ]:
            with (
                patch(
                    "booking.upstream.verified_profile",
                    return_value=(UID, {"role": "staff", "approval_status": status}),
                ),
                patch(
                    "booking.upstream.request",
                    return_value=[{"account_id": UID, "approved": approved}],
                ),
            ):
                if allowed:
                    self.assertEqual(authenticate_provider("synthetic"), (UID, "staff"))
                else:
                    with self.assertRaises(ApiError):
                        authenticate_provider("synthetic")

    def test_wrong_provider_owner_denied(self):
        with (
            patch(
                "booking.upstream.verified_profile",
                return_value=(UID, {"role": "staff", "approval_status": "approved"}),
            ),
            patch("booking.upstream.request", return_value=[{"account_id": ID, "approved": True}]),
        ):
            with self.assertRaises(ApiError):
                authenticate_provider("synthetic")
