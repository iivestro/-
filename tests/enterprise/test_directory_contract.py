"""Contract tests for the existing public directory service (local WSGI only)."""
import json
import sys
import unittest
from pathlib import Path
from urllib.parse import urlencode

ROOT = Path(__file__).resolve().parents[2]
DIRECTORY = ROOT / "services" / "portal-directory"
sys.path.insert(0, str(DIRECTORY))
from service import application


class DirectoryContract(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.catalog = {row[0]: row[1] for row in json.loads(
            (DIRECTORY / "catalog.json").read_text(encoding="utf-8"))}

    def request(self, path="/related", method="GET", query=""):
        result = []
        body = b"".join(application(
            {"PATH_INFO": path, "REQUEST_METHOD": method, "QUERY_STRING": query},
            lambda status, headers: result.append((status, dict(headers)))))
        self.assertEqual(len(result), 1)
        status, headers = result[0]
        self.assertEqual(headers["Content-Type"], "application/json; charset=utf-8")
        self.assertEqual(int(headers["Content-Length"]), len(body))
        return status, headers, json.loads(body)

    def test_every_public_portal_has_bounded_known_results(self):
        for page in self.catalog:
            with self.subTest(page=page):
                status, _, rows = self.request(query=urlencode({"page": page}))
                self.assertEqual(status, "200 OK")
                self.assertLessEqual(len(rows), 3)
                paths = [row["path"] for row in rows]
                self.assertEqual(len(paths), len(set(paths)))
                self.assertNotIn(page, paths)
                for row in rows:
                    self.assertEqual(set(row), {"path", "title"})
                    self.assertEqual(row["title"], self.catalog[row["path"]])

    def test_unknown_and_empty_values(self):
        for page in ("", "unlisted", "unknown/path"):
            with self.subTest(page=page):
                status, _, rows = self.request(query=urlencode({"page": page}))
                self.assertEqual((status, rows), ("404 Not Found", []))

    def test_non_get_methods_rejected(self):
        for method in ("POST", "PUT", "PATCH", "DELETE", "OPTIONS"):
            with self.subTest(method=method):
                status, headers, rows = self.request(method=method, query="page=patients.html")
                self.assertEqual((status, rows), ("405 Method Not Allowed", []))
                self.assertEqual(headers["Allow"], "GET")

    def test_unknown_routes(self):
        for path in ("/", "/related/", "/unknown"):
            with self.subTest(path=path):
                status, _, rows = self.request(path=path, query="page=patients.html")
                self.assertEqual((status, rows), ("404 Not Found", []))

    def test_deterministic_rankings(self):
        for page in self.catalog:
            query = urlencode({"page": page})
            self.assertEqual(self.request(query=query), self.request(query=query))


if __name__ == "__main__":
    unittest.main()
