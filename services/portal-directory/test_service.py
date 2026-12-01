import os
import unittest
from django.test import Client
os.environ.setdefault("DJANGO_SECRET_KEY", "ephemeral-unit-test-key")
from service import application


class DirectoryTest(unittest.TestCase):
    def request(self, query, method="GET"):
        response = Client(HTTP_HOST="localhost").generic(method, "/related?" + query)
        return response.status_code, response.json() if response.status_code != 405 else []

    def test_related(self):
        status, rows = self.request("page=patients.html")
        self.assertEqual(status, 200)
        self.assertIn("visit-services.html", [row["path"] for row in rows])
        self.assertNotIn("patients.html", [row["path"] for row in rows])

    def test_unknown(self):
        self.assertEqual(self.request("page=unlisted"), (404, []))

    def test_read_only(self):
        self.assertEqual(self.request("", "POST")[0], 405)
