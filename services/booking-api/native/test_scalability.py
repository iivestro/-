from concurrent.futures import ThreadPoolExecutor
from datetime import time, timedelta
from uuid import uuid4
from unittest.mock import patch

from django.conf import settings
from django.contrib.auth.models import AnonymousUser
from django.contrib.sessions.models import Session
from django.core.cache import cache
from django.db import connections
from django.http import HttpResponse
from django.test import Client, SimpleTestCase, TestCase, TransactionTestCase, override_settings
from django.urls import resolve
from django.utils import timezone
from django.utils.crypto import get_random_string
from redis import RedisError
from rest_framework.test import APIRequestFactory

from .directory import invalidate_specialties
from .limits import SharedAnonRateThrottle, allow_login_attempt, redis_client
from .models import Account, Appointment, BroadcastFanout, Clinic, Delivery, Device, Notice, Offer
from .models import RequestReplay, Shift, Specialty
from .push import enqueue_broadcast, fanout_one_batch
from .push_circuit import PushCircuit


REDIS_URL = settings.CACHES["default"]["LOCATION"]


@override_settings(HADER_LIMIT_REDIS_URL=REDIS_URL, HADER_PUSH_CIRCUIT_REDIS_URL=REDIS_URL)
class SharedRedisTests(SimpleTestCase):
    def test_concurrent_windows_never_exceed_budget_and_fail_closed(self):
        class IsolatedThrottle(SharedAnonRateThrottle):
            scope = uuid4().hex
            rate = "12/min"

        def attempt(_):
            request = APIRequestFactory().get("/v2/session", REMOTE_ADDR="192.0.2.10")
            request.user = AnonymousUser()
            return IsolatedThrottle().allow_request(request, None)

        with ThreadPoolExecutor(max_workers=16) as pool:
            self.assertEqual(sum(pool.map(attempt, range(40))), 12)
        with patch("native.limits.redis_client", side_effect=RedisError):
            self.assertFalse(attempt(0))

    def test_account_login_budget_is_shared_across_workers(self):
        identifier = uuid4().hex
        with ThreadPoolExecutor(max_workers=16) as pool:
            self.assertEqual(sum(pool.map(lambda _: allow_login_attempt(identifier), range(40))), 10)
        self.assertFalse(allow_login_attempt(identifier.upper()))
        self.assertTrue(allow_login_attempt(uuid4().hex))
        with patch("native.limits.redis_client", side_effect=RedisError):
            self.assertFalse(allow_login_attempt(uuid4().hex))

    def test_circuit_limits_probes_after_transient_failure(self):
        provider = uuid4().hex
        circuit = PushCircuit(provider)
        redis = redis_client(REDIS_URL)
        self.addCleanup(redis.delete, *circuit.keys)
        for _ in range(5):
            self.assertTrue(circuit.allow())
            circuit.record(failed=True)
        self.assertFalse(PushCircuit(provider).allow())
        redis.delete(circuit.keys[0])  # Simulate expiry of the cooldown.
        self.assertTrue(circuit.allow())
        self.assertFalse(PushCircuit(provider).allow())
        circuit.record(failed=False)
        self.assertTrue(PushCircuit(provider).allow())


class TelemetryPrivacyTests(SimpleTestCase):
    @override_settings(HADER_OTEL_ENDPOINT="http://collector.invalid:4318")
    def test_request_metrics_and_spans_only_use_route_template(self):
        from .telemetry import RequestTelemetry

        uid = str(uuid4())
        path = "/v2/medical/records/" + uid
        request = APIRequestFactory().get(path + "?q=doctor-name", HTTP_COOKIE="session=patient-secret")
        request.resolver_match = resolve(path)
        with (patch("native.telemetry.MeterProvider") as meter, patch("native.telemetry.TracerProvider") as traces,
              patch("native.telemetry.PeriodicExportingMetricReader"), patch("native.telemetry.BatchSpanProcessor")):
            endpoint = RequestTelemetry(lambda _request: HttpResponse(status=403))
            endpoint(request)
        attributes = endpoint.duration.record.call_args.args[1]
        self.assertEqual(attributes, {"http.route": "/v2/medical/records/<uuid:pk>",
                                       "http.request.method": "GET", "http.response.status_code": 403})
        self.assertNotIn("patient-secret", str(traces.mock_calls))
        self.assertNotIn(uid, str(meter.mock_calls) + str(traces.mock_calls))


class ScalingContractTests(TestCase):
    def setUp(self):
        cache.clear()

    @override_settings(HADER_MOBILE_ADMIN_ONLY=True, HADER_ADMIN_MFA_REQUIRED=False)
    def test_only_explicit_public_assets_allow_shared_caching(self):
        asset = "/portal-assets/hader-logo.webp"
        public = self.client.get(asset)
        self.assertEqual(public.status_code, 200)
        self.assertIn("s-maxage=3600", public["Cache-Control"])
        self.assertNotIn("Set-Cookie", public.headers)
        self.assertFalse(public.cookies)
        self.assertIn("Cookie", public["Vary"])
        paths = (asset + ".missing", "/v2/session", "/admin.html", "/doctor-portraits/" + str(uuid4()))
        for path in paths:
            with self.subTest(path=path):
                self.assertEqual(self.client.get(path)["Cache-Control"], "private, no-store")
        self.client.force_login(Account.objects.create_user("patient-cdn", role="patient"))
        self.assertEqual(self.client.get(asset)["Cache-Control"], "private, no-store")

    def test_specialty_cache_keeps_request_origin_and_respects_invalidation(self):
        self.client.force_login(Account.objects.create_user("patient-specialties", role="patient"))
        Specialty.objects.bulk_create([Specialty(name_ar=f"fixture-{i}") for i in range(51)])
        path = "/v2/catalog/specialties"
        self.assertTrue(self.client.get(path).json()["next"].startswith("http://testserver/"))
        with override_settings(ALLOWED_HOSTS=["another.test"]):
            redis_response = self.client.get(path, HTTP_HOST="another.test")
        self.assertTrue(redis_response.json()["next"].startswith("http://another.test/"))
        self.assertEqual(redis_response["Cache-Control"], "private, no-store")
        Specialty.objects.update(is_active=False)
        invalidate_specialties()
        self.assertEqual(self.client.get(path).json()["results"], [])

    def test_booking_creation_replays_after_same_key_without_duplicate_notice(self):
        patient = Account.objects.create_user("patient-replay", role="patient")
        clinician = Account.objects.create_user("doctor-replay", role="doctor")
        clinic = Clinic.objects.create(doctor=clinician, daily_limit=3)
        day = timezone.localdate() + timedelta(days=1)
        Shift.objects.create(clinic=clinic, weekday=day.isoweekday() % 7, starts=time(8), ends=time(17))
        self.client.force_login(patient)
        data = {"kind": "doctor", "doctor_id": str(clinic.pk), "requested_date": day.isoformat(), "notes": "sensitive sample"}
        headers = {"HTTP_IDEMPOTENCY_KEY": uuid4().hex}
        first = self.client.post("/v2/bookings", data, "application/json", **headers)
        self.assertEqual(first.status_code, 201, first.content)
        replay = self.client.post("/v2/bookings", data, "application/json", **headers)
        self.assertEqual(replay.status_code, 201)
        self.assertEqual(replay.json(), first.json())
        self.assertEqual(replay["Idempotency-Replayed"], "true")
        conflict = self.client.post("/v2/bookings", {**data, "notes": "different"}, "application/json", **headers)
        self.assertEqual(conflict.status_code, 409)
        self.assertEqual(Appointment.objects.count(), 1)
        self.assertEqual(Notice.objects.count(), 1)
        self.assertNotIn(b"sensitive sample", bytes(RequestReplay.objects.get().encrypted_response))
        self.client.force_login(clinician)
        self.assertEqual(self.client.post("/v2/bookings", data, "application/json", **headers).status_code, 403)

    def test_broadcast_restarts_in_batches_without_sending_to_new_devices(self):
        patient = Account.objects.create_user("notified", role="patient")
        now = timezone.now()
        session = Session.objects.create(session_key=get_random_string(32), expire_date=now + timedelta(hours=1))
        Device.objects.bulk_create([
            Device(account=patient, session=session, identity=uuid4().hex, subscription={}) for _ in range(1001)
        ])
        notice = Notice.objects.create(audience="patient", body="عرض")
        enqueue_broadcast(notice)
        skipped = Device.objects.create(account=patient, session=session, identity=uuid4().hex, subscription={})
        self.assertTrue(fanout_one_batch())
        self.assertEqual(Delivery.objects.count(), 1000)
        self.assertTrue(BroadcastFanout.objects.exists())
        self.assertTrue(fanout_one_batch())
        self.assertFalse(fanout_one_batch())
        self.assertEqual(Delivery.objects.count(), 1001)
        self.assertFalse(Delivery.objects.filter(device=skipped).exists())


class ConcurrentReplayTests(TransactionTestCase):
    @override_settings(HADER_ADMIN_MFA_REQUIRED=False)
    def test_two_replicas_create_one_offer_for_the_same_key(self):
        cache.clear()
        admin = Account.objects.create_user("admin-replay", role="admin")
        original = Client()
        original.force_login(admin)
        cookie = original.cookies[settings.SESSION_COOKIE_NAME].value
        key = uuid4().hex

        def submit(_):
            client = Client()
            client.cookies[settings.SESSION_COOKIE_NAME] = cookie
            try:
                response = client.post("/v2/offers", {"body": "عرض", "audience": "doctor"}, "application/json",
                                       HTTP_IDEMPOTENCY_KEY=key)
                return response.status_code, response.json()
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=2) as pool:
            first, second = pool.map(submit, range(2))
        self.assertEqual(first, second)
        self.assertEqual(first[0], 201)
        self.assertEqual(Offer.objects.count(), 1)
        self.assertEqual(BroadcastFanout.objects.count(), 1)
