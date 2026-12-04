import io
import unittest
from contextlib import redirect_stdout
from unittest.mock import patch

from check_public_health import check


class PublicHealthTest(unittest.TestCase):
    def test_separate_liveness_and_readiness_results(self):
        with patch("check_public_health.HTTPSConnection") as connection, redirect_stdout(io.StringIO()) as report:
            response = connection.return_value.getresponse.return_value
            response.status = 200
            response.read.side_effect = [b'{"service":"hader-native","status":"ok"}', b'{"status":"ready"}']
            self.assertTrue(check("https://hader.example.invalid"))
            response.read.side_effect = [b'{"service":"hader-native","status":"ok"}', b'{"status":"unavailable"}']
            self.assertFalse(check("https://hader.example.invalid"))
        self.assertIn("| `/ready` | 200 |", report.getvalue())
        self.assertEqual(report.getvalue().count("FAIL"), 1)

    def test_redirect_or_connection_failure_fails_probe(self):
        with patch("check_public_health.HTTPSConnection") as connection, redirect_stdout(io.StringIO()):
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
