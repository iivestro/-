from django.test import Client, SimpleTestCase
from unittest.mock import patch

from .views import ORIGIN


class LegacyMethodContractTests(SimpleTestCase):
    paths = (
        "/v1/admin/actions",
        "/v1/read/schedules",
        "/v1/read/appointments",
        "/v1/bookings",
        "/v1/bookings/decision",
        "/v1/visit-services",
        "/v1/home-services/directory",
        "/v1/representatives",
        "/v1/medical/history",
        "/v1/medical/records",
        "/v1/emergency/doctor",
        "/v1/home-services/patient",
        "/v1/home-services/provider",
    )

    def test_methods_and_cors(self):
        for path in self.paths:
            with self.subTest(path=path):
                denied = self.client.get(path, HTTP_ORIGIN=ORIGIN)
                self.assertEqual(denied.status_code, 405)
                self.assertEqual(denied.json(), {"error": "method_not_allowed"})
                self.assertEqual(denied["Access-Control-Allow-Origin"], ORIGIN)
                self.assertEqual(set(denied["Allow"].split(", ")), {"POST", "OPTIONS"})
                preflight = self.client.options(path, HTTP_ORIGIN=ORIGIN)
                self.assertEqual(preflight.status_code, 200)
                self.assertEqual(preflight.json(), {"ok": True})
                foreign = self.client.get(path, HTTP_ORIGIN="https://example.invalid")
                self.assertEqual(foreign.status_code, 403)
                self.assertEqual(foreign.json(), {"error": "origin_denied"})
                self.assertEqual(
                    self.client.post(
                        path, data={}, content_type="application/json", HTTP_ORIGIN=ORIGIN
                    ).status_code,
                    401,
                )

    def test_explicit_bearer_required_even_with_cookie_and_csrf_enforced(self):
        browser = Client(enforce_csrf_checks=True)
        browser.cookies["sessionid"] = "synthetic-cookie"
        with (
            patch(
                "booking.views.upstream.authenticate", return_value=("fixture", "patient")
            ) as authenticate,
            patch("booking.views.schedules", return_value={"results": []}),
        ):
            for path in self.paths:
                self.assertEqual(
                    browser.post(
                        path, data={}, content_type="application/json", HTTP_ORIGIN=ORIGIN
                    ).status_code,
                    401,
                )
            authenticate.assert_not_called()
            denied = browser.post(
                "/v1/read/schedules",
                data={},
                content_type="application/json",
                HTTP_ORIGIN="https://example.invalid",
                HTTP_AUTHORIZATION="Bearer a.b.c",
            )
            self.assertEqual(denied.status_code, 403)
            authenticate.assert_not_called()
            allowed = browser.post(
                "/v1/read/schedules",
                data={},
                content_type="application/json",
                HTTP_ORIGIN=ORIGIN,
                HTTP_AUTHORIZATION="Bearer a.b.c",
            )
            self.assertEqual(allowed.status_code, 200)
            authenticate.assert_called_once_with("a.b.c")
