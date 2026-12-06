"""Regression checks for the Cloudflare asset configuration, without modifying Pages."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from email.message import Message
from unittest.mock import patch
from urllib.error import HTTPError

import check_cloudflare_live as live

import build_public_site as build


class CloudflareHtmlTests(unittest.TestCase):
    def test_native_html_routes_and_security(self):
        config = json.loads((build.ROOT / "wrangler.jsonc").read_text(encoding="utf-8"))
        self.assertEqual(config["assets"]["html_handling"], "auto-trailing-slash")
        self.assertEqual(config["assets"]["directory"], "./_site")
        self.assertNotIn("not_found_handling", config["assets"])
        self.assertIn("previews", config)
        with TemporaryDirectory() as directory:
            original = build.SITE
            try:
                build.SITE = Path(directory)
                pages = []
                for name in ("index.html", "patients.html", "doctor.html"):
                    page = build.SITE / name
                    page.write_text(
                        '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'strict-dynamic\' \'sha384-example\'; object-src \'none\'">',
                        encoding="utf-8",
                    )
                    pages.append(page)
                build.write_cloudflare_headers(pages)
                self.assertFalse((build.SITE / "_redirects").exists())
                rules = (build.SITE / "_headers").read_text(encoding="utf-8")
                for route in ("/", "/index.html", "/patients", "/patients.html", "/doctor", "/doctor.html"):
                    self.assertIn("\n" + route + "\n  Content-Type: text/html; charset=utf-8\n", rules)
                self.assertIn("frame-ancestors 'none'", rules)
                self.assertIn("X-Frame-Options: DENY", rules)
                self.assertEqual(rules.count("script-src 'strict-dynamic'"), 6)
            finally:
                build.SITE = original


class CloudflareLiveProbeTests(unittest.TestCase):
    @patch("check_cloudflare_live.urlopen")
    def test_html_and_css_share_the_identified_client(self, opener):
        for path in ("/", "/index.html", "/patients.html", "/doctor.html", "/assets/css/index-1.css"):
            live.fetch(path)
        self.assertEqual(opener.call_count, 5)
        for call in opener.call_args_list:
            request = call.args[0]
            self.assertEqual(request.get_header("User-agent"), "HADER-Release-Check/1.0")
            self.assertEqual(request.get_header("Cache-control"), "no-cache")
            self.assertEqual(request.get_method(), "GET")
            self.assertTrue(request.full_url.startswith(live.ORIGIN + "/"))
            self.assertEqual(call.kwargs, {"timeout": 20})

    @patch("check_cloudflare_live.urlopen")
    def test_forbidden_still_fails_with_path_and_edge_diagnostics(self, opener):
        path = "/assets/css/index-1.css"
        headers = Message()
        headers["CF-Ray"] = "test-ray"
        headers["cf-mitigated"] = "challenge"
        opener.side_effect = HTTPError(live.ORIGIN + path, 403, "Forbidden", headers, None)
        with self.assertRaisesRegex(RuntimeError, r"/assets/css/index-1.css: HTTP 403; CF-Ray=test-ray; cf-mitigated=challenge"):
            live.fetch(path)
        self.assertEqual(opener.call_count, 1)


if __name__ == "__main__":
    unittest.main()
