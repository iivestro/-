"""Emit bounded numeric samples only. Intended for a Linux Compose API container."""
import os
from pathlib import Path
from shutil import disk_usage
from time import sleep, time_ns

import requests
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import connection
from django.http import HttpRequest
from redis import Redis

from native.http import ready


def cpu_sample():
    counters = [int(v) for v in Path("/proc/stat").read_text().splitlines()[0].split()[1:9]]
    return sum(counters), counters[3] + counters[4]


def collect():
    total, idle = cpu_sample()
    sleep(1)
    end, rest = cpu_sample()
    memory = dict(line.split(": ", 1) for line in Path("/proc/meminfo").read_text().splitlines()
                  if line.startswith(("MemTotal:", "MemAvailable:")))
    disk = disk_usage("/")
    with connection.cursor() as cursor:
        cursor.execute("SELECT count(*)::float / current_setting('max_connections')::int FROM pg_stat_activity WHERE backend_type='client backend'")
        saturation = cursor.fetchone()[0]
    with Redis.from_url(os.environ["CELERY_BROKER_URL"], socket_timeout=2,
                        socket_connect_timeout=2) as broker:
        depth = broker.llen("celery")
    probe = HttpRequest()
    probe.method = "GET"
    return {
        "processor_busy": 1 - (rest - idle) / max(end - total, 1),
        "memory_used": 1 - int(memory["MemAvailable"].split()[0]) / int(memory["MemTotal"].split()[0]),
        "volume_used": 1 - disk.free / disk.total,
        "database_connections": saturation,
        "queue_depth": depth,
        "services_ready": int(ready(probe).status_code == 200),
    }


def publish(samples):
    stamp = str(time_ns())
    samples = {**samples, "last_sample": int(stamp) // 1000000000}
    metrics = [{"name": "hader_ops_" + key, "gauge": {"dataPoints": [
        {"asDouble": value, "timeUnixNano": stamp}]}} for key, value in samples.items()]
    response = requests.post("http://otel:4318/v1/metrics", timeout=5, allow_redirects=False,
                             json={"resourceMetrics": [{"scopeMetrics": [{"metrics": metrics}]}]})
    if response.status_code != 200 or response.json().get("partialSuccess", {}).get("rejectedDataPoints"):
        raise CommandError("Telemetry not accepted.")


class Command(BaseCommand):
    help = "Sample server capacity and service readiness once per scheduler invocation."

    def handle(self, **options):
        if settings.HADER_OTEL_ENDPOINT != "http://otel:4318":
            raise CommandError("Enable the private monitoring overlay.")
        publish(collect())
