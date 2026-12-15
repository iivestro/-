import os
import subprocess
import sys
from pathlib import Path

from django.test import SimpleTestCase


class CeleryConfigurationTests(SimpleTestCase):
    def run_app(self, code, **overrides):
        env = os.environ.copy()
        env.pop("CELERY_RESULT_BACKEND", None)
        env.update(CELERY_BROKER_URL="redis://fixture.invalid:6379/0")
        env.update(overrides)
        return subprocess.run(
            [sys.executable, "-c", code],
            cwd=Path(__file__).resolve().parents[1],
            env=env,
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )

    def test_worker_config_keeps_broker_and_disables_results(self):
        result = self.run_app(
            "from celery.backends.base import DisabledBackend; "
            "from native.celery_app import app; "
            "assert app.conf.broker_url == 'redis://fixture.invalid:6379/0'; "
            "assert app.conf.task_ignore_result; "
            "assert isinstance(app.backend, DisabledBackend); "
            "assert 'appointment-reminders' in app.conf.beat_schedule"
        )
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_worker_rejects_external_result_backend_configuration(self):
        result = self.run_app(
            "from native.celery_app import app",
            CELERY_RESULT_BACKEND="redis://fixture.invalid:6379/1",
        )
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("HADER Celery result backends are disabled", result.stderr)
