"""Regression checks for the Cloudflare asset configuration, without modifying Pages."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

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


if __name__ == "__main__":
    unittest.main()
