from io import BytesIO
from unittest.mock import patch

from django.test import TestCase, override_settings


class ReadinessTests(TestCase):
    @override_settings(MEDICAL_CLAMAV_HOST="scanner", MEDICAL_CLAMAV_PORT=3310)
    @patch("native.views.storage")
    @patch("native.medical_files.socket.create_connection")
    def test_dependency_status_tracks_the_configured_scanner(self, connect, storage):
        scanner = connect.return_value.__enter__.return_value
        for reply, expected in ((b"PONG\x00", 200), (b"PONG!", 503)):
            with self.subTest(reply=reply):
                scanner.makefile.return_value = BytesIO(reply)
                status = self.client.get("/ready")
                self.assertEqual(status.status_code, expected)
                self.assertEqual(
                    status.json(), {"status": "ready" if expected == 200 else "unavailable"}
                )
        connect.assert_called_with(("scanner", 3310), timeout=2)
        scanner.sendall.assert_called_with(b"zPING\x00")
        connect.side_effect = ConnectionRefusedError
        self.assertEqual(self.client.get("/ready").status_code, 503)
        self.assertEqual(self.client.get("/health").status_code, 200)
        storage.return_value.head_bucket.assert_called()

    @override_settings(MEDICAL_CLAMAV_HOST="")
    @patch("native.views.storage")
    @patch("native.medical_files.socket.create_connection")
    def test_development_without_scanner_remains_ready(self, connect, _):
        self.assertEqual(self.client.get("/ready").status_code, 200)
        connect.assert_not_called()
