"""Regression tests for the disposable Mailpit link extractor."""

import io
import json
import runpy
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

SCRIPT = Path(__file__).with_name("representative_link.py")
TARGET = "original-representative@staging.invalid"
VALID_LINK = (
    "https://localhost:18443/representatives.html"
    "#verify_account=00000000-0000-4000-8000-000000000001"
    "&verify_token=abc123-" + "0" * 32
)


def payload(data):
    return io.BytesIO(json.dumps(data).encode())


class RepresentativeLinkTests(unittest.TestCase):
    def run_script(self, message_id, link=VALID_LINK):
        listing = {"messages": [{"ID": message_id, "To": [{"Address": TARGET}]}]}
        output = io.StringIO()
        with patch(
            "urllib.request.urlopen", side_effect=[payload(listing), payload({"Text": link})]
        ) as request:
            with redirect_stdout(output):
                runpy.run_path(str(SCRIPT))
        return output.getvalue().strip(), request

    def test_valid_link(self):
        link, request = self.run_script("safe-ID_123")
        self.assertEqual(link, VALID_LINK)
        self.assertEqual(request.call_count, 2)
        self.assertEqual(request.call_args.args[0], "http://mail:8025/api/v1/message/safe-ID_123")

    def test_rejects_invalid_message_ids_before_second_request(self):
        for value in ("../messages", "%2f", "id?x=1", "", None):
            with self.subTest(value=value):
                listing = {"messages": [{"ID": value, "To": [{"Address": TARGET}]}]}
                with patch("urllib.request.urlopen", return_value=payload(listing)) as request:
                    with self.assertRaises(ValueError):
                        runpy.run_path(str(SCRIPT))
                    self.assertEqual(request.call_count, 1)

    def test_rejects_unexpected_link_destinations(self):
        for link in (
            "https://evil.invalid/representatives.html",
            "https://localhost:443/representatives.html",
            "https://user@localhost:18443/representatives.html",
            "http://localhost:18443/representatives.html",
            "https://localhost:18443/other",
        ):
            with self.subTest(link=link), self.assertRaises(ValueError):
                self.run_script("safe-ID", link)

    def test_rejects_malformed_verification_fragments(self):
        for link in (
            VALID_LINK.split("#")[0],
            VALID_LINK.replace("#", "?"),
            VALID_LINK.replace("verify_account=", "unexpected="),
            VALID_LINK.replace("00000000-0000-4000-8000-000000000001", "invalid"),
            VALID_LINK.replace("abc123-", "invalid!"),
            VALID_LINK + "&verify_token=duplicate",
            VALID_LINK + "&redirect=https://example.invalid",
        ):
            with self.subTest(link=link), self.assertRaises(ValueError):
                self.run_script("safe-ID", link)


if __name__ == "__main__":
    unittest.main()
