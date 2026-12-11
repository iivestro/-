from unittest.mock import patch

from django.core.management import call_command, CommandError
from django.http import HttpResponse
from django.test import TestCase, override_settings

from .management.commands import operations_snapshot as snapshot


class OperationsTests(TestCase):
    @override_settings(HADER_OTEL_ENDPOINT="")
    def test_no_unconfigured_egress(self):
        with self.assertRaises(CommandError):
            call_command("operations_snapshot")

    @override_settings(HADER_OTEL_ENDPOINT="http://otel:4318")
    @patch.dict(snapshot.os.environ, CELERY_BROKER_URL="redis://fixture.invalid")
    @patch.object(snapshot, "ready", return_value=HttpResponse(status=503))
    @patch.object(snapshot.Redis, "from_url")
    @patch.object(snapshot.requests, "post")
    def test_bounded_telemetry(self, post, broker, probe):
        broker.return_value.__enter__.return_value.llen.return_value = 4
        post.return_value.status_code = 200
        post.return_value.json.return_value = {}
        call_command("operations_snapshot")
        options = post.call_args.kwargs
        self.assertFalse(options["allow_redirects"])
        metrics = options["json"]["resourceMetrics"][0]["scopeMetrics"][0]["metrics"]
        values = {m["name"]: m["gauge"]["dataPoints"][0]["asDouble"] for m in metrics}
        self.assertEqual(len(values), 7)
        self.assertEqual(values["hader_ops_services_ready"], 0)
        self.assertEqual(values["hader_ops_queue_depth"], 4)
        self.assertNotIn("fixture", str(metrics))
        post.return_value.status_code = 302
        with self.assertRaises(CommandError):
            snapshot.publish(values)
