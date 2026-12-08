"""Compatibility checks for disposable curl session jars."""

import tempfile
import unittest
from pathlib import Path
from urllib.request import Request

from read_latency import load_fixture_session


class FixtureSessionTests(unittest.TestCase):
    def test_curl_session_cookie_compatibility(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "cookies"
            path.write_text(
                "# Netscape HTTP Cookie File\n"
                "#HttpOnly_localhost\tFALSE\t/\tTRUE\t0\tfixture\tsynthetic\n"
                "localhost\tFALSE\t/\tTRUE\t1\texpired\tignored\n"
                "localhost\tFALSE\t/\tFALSE\t0\tinsecure\tignored\n"
                "example.invalid\tFALSE\t/\tTRUE\t0\tforeign\tignored\n",
                encoding="ascii",
            )
            jar = load_fixture_session(path)
            request = Request("https://localhost:18443/v2/session")
            jar.add_cookie_header(request)
            self.assertEqual(request.get_header("Cookie"), "fixture=synthetic")
            for url in ("http://localhost:18443/v2/session", "https://example.invalid/v2/session"):
                request = Request(url)
                jar.add_cookie_header(request)
                self.assertIsNone(request.get_header("Cookie"))


if __name__ == "__main__":
    unittest.main()
