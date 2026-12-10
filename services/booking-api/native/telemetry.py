"""OTLP telemetry with bounded, application-defined request attributes."""
from time import perf_counter
from uuid import uuid4

from django.conf import settings
from opentelemetry.exporter.otlp.proto.http.metric_exporter import OTLPMetricExporter
from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
from opentelemetry.sdk.metrics import MeterProvider
from opentelemetry.sdk.metrics.export import PeriodicExportingMetricReader
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor
from opentelemetry.sdk.trace.sampling import TraceIdRatioBased
from opentelemetry.trace import SpanKind, StatusCode

METHODS = {"GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"}
LATENCY_BUCKETS = (0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 0.75, 1.0, 2.0, 5.0, 10.0)


class RequestTelemetry:
    def __init__(self, get_response):
        self.get_response = get_response
        endpoint = settings.HADER_OTEL_ENDPOINT.rstrip("/")
        resource = Resource({
            "service.name": "hader-api",
            # Prometheus needs a unique source for independent Gunicorn worker counters.
            "service.instance.id": uuid4().hex,
        })
        reader = PeriodicExportingMetricReader(OTLPMetricExporter(endpoint=endpoint + "/v1/metrics", timeout=2))
        meter = MeterProvider(resource=resource, metric_readers=[reader]).get_meter("hader.http")
        self.duration = meter.create_histogram(
            "hader_http_request_duration", unit="s", explicit_bucket_boundaries_advisory=LATENCY_BUCKETS,
        )
        self.traces = TracerProvider(resource=resource, sampler=TraceIdRatioBased(0.05))
        self.traces.add_span_processor(BatchSpanProcessor(
            OTLPSpanExporter(endpoint=endpoint + "/v1/traces", timeout=2), max_queue_size=512,
        ))
        self.tracer = self.traces.get_tracer("hader.http")

    def __call__(self, request):
        start = perf_counter()
        raw_method = request.method
        method = raw_method if raw_method in METHODS else "OTHER"
        # No headers, URL values, bodies, identities, or exception messages enter telemetry.
        with self.tracer.start_as_current_span(
            "HTTP " + method, kind=SpanKind.SERVER, record_exception=False, set_status_on_exception=False,
        ) as span:
            response = self.get_response(request)
            match = request.resolver_match
            route = match.route if match else "unresolved"
            attributes = {
                "http.route": ("/" + route) if match else route,
                "http.request.method": method,
                "http.response.status_code": response.status_code,
            }
            self.duration.record(perf_counter() - start, attributes)
            span.set_attributes(attributes)
            if response.status_code >= 500:
                span.set_status(StatusCode.ERROR)
        return response
