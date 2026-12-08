import io
import unittest
from contextlib import redirect_stdout
from unittest.mock import patch

from check_public_health import check, secure_headers


class PublicHealthTest(unittest.TestCase):
    def test_separate_liveness_and_readiness_results(self):
        with (
            patch("check_public_health.HTTPSConnection") as connection,
            redirect_stdout(io.StringIO()) as report,
        ):
            response = connection.return_value.getresponse.return_value
            response.status = 200
            response.getheader.side_effect = {
                "Strict-Transport-Security": "max-age=31536000",
                "X-Content-Type-Options": "nosniff",
                "X-Frame-Options": "DENY",
                "Referrer-Policy": "no-referrer",
                "Content-Security-Policy": "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
            }.get
            response.read.side_effect = [
                b'{"service":"hader-native","status":"ok"}',
                b'{"status":"ready"}',
            ]
            self.assertTrue(check("https://hader.example.invalid"))
            response.read.side_effect = [
                b'{"service":"hader-native","status":"ok"}',
                b'{"status":"unavailable"}',
            ]
            self.assertFalse(check("https://hader.example.invalid"))
        self.assertIn("| `/ready` | 200 |", report.getvalue())
        self.assertEqual(report.getvalue().count("FAIL"), 1)

    def test_missing_or_weak_security_headers_fail(self):
        headers = {
            "Strict-Transport-Security": "max-age=31536000",
            "X-Content-Type-Options": "nosniff",
            "X-Frame-Options": "DENY",
            "Referrer-Policy": "no-referrer",
            "Content-Security-Policy": "default-src 'none'; base-uri 'none'; frame-ancestors 'none'",
        }
        with patch("check_public_health.HTTPSConnection") as connection:
            response = connection.return_value.getresponse.return_value
            response.getheader.side_effect = headers.get
            self.assertTrue(secure_headers(response))
            for key in tuple(headers):
                with self.subTest(header=key):
                    value = headers.pop(key)
                    self.assertFalse(secure_headers(response))
                    headers[key] = value
            headers["Strict-Transport-Security"] = "max-age=0"
            self.assertFalse(secure_headers(response))
            headers["Strict-Transport-Security"] = "max-age=31536000; max-age=0"
            self.assertFalse(secure_headers(response))

    def test_redirect_or_connection_failure_fails_probe(self):
        with (
            patch("check_public_health.HTTPSConnection") as connection,
            redirect_stdout(io.StringIO()),
        ):
            response = connection.return_value.getresponse.return_value
            response.status = 301
            self.assertFalse(check("https://hader.example.invalid"))
            response.read.assert_not_called()
            connection.return_value.request.side_effect = TimeoutError
            self.assertFalse(check("https://hader.example.invalid"))

    def test_plain_http_credentials_and_non_origin_paths_are_rejected(self):
        for origin in (
            "http://hader.example.invalid",
            "https://user:pass@hader.example.invalid",
            "https://hader.example.invalid/api",
        ):
            with self.subTest(origin=origin), self.assertRaises(ValueError):
                check(origin)
