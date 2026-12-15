import os
import runpy
from functools import partial
from pathlib import Path
from unittest.mock import patch

from celery import Celery
from celery.backends.base import DisabledBackend
from django.test import SimpleTestCase


BROKER_URL = "redis://fixture.invalid:6379/0"
APP_PATH = Path(__file__).with_name("celery_app.py")


class CeleryConfigurationTests(SimpleTestCase):
    def load_app(self, result_backend=None):
        with (
            patch.dict(os.environ, {"CELERY_BROKER_URL": BROKER_URL}),
            patch("celery.Celery", new=partial(Celery, set_as_current=False)),
        ):
            os.environ.pop("CELERY_RESULT_BACKEND", None)
            if result_backend is not None:
                os.environ["CELERY_RESULT_BACKEND"] = result_backend
            return runpy.run_path(str(APP_PATH))["app"]

    def test_worker_config_keeps_broker_and_disables_results(self):
        app = self.load_app()
        self.addCleanup(app.close)

        self.assertEqual(app.conf.broker_url, BROKER_URL)
        self.assertTrue(app.conf.task_ignore_result)
        self.assertIsInstance(app.backend, DisabledBackend)
        self.assertEqual(
            app.conf.beat_schedule["appointment-reminders"]["task"],
            "native.tasks.remind_appointments",
        )

    def test_worker_rejects_external_result_backend_configuration(self):
        for backend in ("redis://fixture.invalid:6379/1", "rpc://"):
            with (
                self.subTest(backend=backend),
                self.assertRaisesRegex(RuntimeError, "HADER Celery result backends are disabled"),
            ):
                self.load_app(result_backend=backend)
