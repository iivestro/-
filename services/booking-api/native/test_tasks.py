from unittest.mock import patch
from django.test import SimpleTestCase
from .tasks import clear_expired_sessions


class BackgroundTaskTests(SimpleTestCase):
    @patch("native.tasks.call_command")
    def test_session_cleanup(self, command):
        clear_expired_sessions.run()
        command.assert_called_once_with("clearsessions")
