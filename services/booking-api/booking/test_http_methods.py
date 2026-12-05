from django.test import SimpleTestCase

from .views import ORIGIN


class LegacyMethodContractTests(SimpleTestCase):
    paths = (
        "/v1/admin/actions", "/v1/read/schedules", "/v1/read/appointments",
        "/v1/bookings", "/v1/bookings/decision", "/v1/visit-services",
        "/v1/home-services/directory", "/v1/representatives", "/v1/medical/history",
        "/v1/medical/records", "/v1/emergency/doctor", "/v1/home-services/patient",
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
                self.assertEqual(self.client.post(path, data={}, content_type="application/json",
                                                  HTTP_ORIGIN=ORIGIN).status_code, 401)
