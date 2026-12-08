import json
import unittest
from service import application


class DirectoryTest(unittest.TestCase):
    def request(self, query, method="GET"):
        status = []
        data = application(
            {"PATH_INFO": "/related", "REQUEST_METHOD": method, "QUERY_STRING": query},
            lambda value, headers: status.append(value),
        )
        return status[0], json.loads(data[0])

    def test_related(self):
        status, rows = self.request("page=patients.html")
        self.assertEqual(status, "200 OK")
        self.assertIn("visit-services.html", [row["path"] for row in rows])
        self.assertNotIn("patients.html", [row["path"] for row in rows])

    def test_unknown(self):
        self.assertEqual(self.request("page=unlisted"), ("404 Not Found", []))

    def test_read_only(self):
        self.assertEqual(self.request("", "POST")[0], "405 Method Not Allowed")
