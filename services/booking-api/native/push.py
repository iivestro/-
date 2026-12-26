import base64
import hashlib
import json
import re
from datetime import timedelta
from urllib.parse import urlsplit

import requests
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from django.conf import settings
from django.db import connection, transaction
from django.utils import timezone
from py_vapid import Vapid
from pywebpush import WebPushException, webpush
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import BroadcastFanout, Delivery, Device
from .push_circuit import PushCircuit


def decode(value):
    if not isinstance(value, str) or not re.fullmatch(r"[a-zA-Z0-9_-]{1,128}={0,2}", value):
        raise ValueError
    return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))


def allowed_push_host(host):
    if not host or len(host) > 253:
        return False
    if host in (
        "fcm.googleapis.com",
        "updates.push.services.mozilla.com",
    ):
        return True
    for domain in ("push.apple.com", "notify.windows.com"):
        if host == domain:
            return True
        suffix = "." + domain
        if host.endswith(suffix):
            labels = host[:-len(suffix)].split(".")
            return all(
                1 <= len(label) <= 63
                and all(c in "abcdefghijklmnopqrstuvwxyz0123456789-" for c in label)
                and not label.startswith("-")
                and not label.endswith("-")
                for label in labels
            )
    return False


def subscription(data):
    if "expo" in data:
        token = data["expo"]
        if isinstance(token, str) and re.fullmatch(r"(?:Exponent|Expo)PushToken\[[a-zA-Z0-9_-]{8,200}\]", token):
            return token, {"expo": token}
    else:
        try:
            endpoint = data["endpoint"]
            if not isinstance(endpoint, str) or len(endpoint) > 2048:
                raise ValueError
            url = urlsplit(endpoint)
            if (len(endpoint) > 2048 or url.scheme != "https" or url.netloc != url.hostname
                    or not allowed_push_host(url.hostname) or not url.path or url.fragment):
                raise ValueError
            keys = {k: data["keys"][k] for k in ("auth", "p256dh")}
            if len(decode(keys["auth"])) != 16:
                raise ValueError
            ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), decode(keys["p256dh"]))
            return endpoint, {"endpoint": endpoint, "keys": keys}
        except (ValueError, KeyError, TypeError, AttributeError):
            pass
    raise serializers.ValidationError("Invalid device subscription.")


class Devices(APIView):
    def get(self, request):
        if not settings.VAPID_PRIVATE_KEY:
            return Response({"detail": "Web Push signing key unavailable."}, 503)
        key = Vapid.from_string(settings.VAPID_PRIVATE_KEY).public_key.public_bytes(
            serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
        return Response({"publicKey": base64.urlsafe_b64encode(key).decode().rstrip("=")})

    @transaction.atomic
    def put(self, request):
        expected = request.data.get("account_id")
        if expected is not None and expected != str(request.user.pk):
            return Response(status=409)
        endpoint, values = subscription(request.data)
        identity = hashlib.sha256(endpoint.encode()).hexdigest()
        device, created = Device.objects.get_or_create(identity=identity, defaults={
            "account": request.user, "session_id": request.session.session_key, "subscription": values})
        if not created:
            device = Device.objects.select_for_update().get(pk=device.pk)
            if device.account_id != request.user.pk:
                return Response(status=409)
            device.subscription = values
            device.session_id = request.session.session_key
            device.save(update_fields=["subscription", "session"])
        return Response(status=204)

    def delete(self, request):
        expected = request.data.get("account_id")
        if expected is not None and expected != str(request.user.pk):
            return Response(status=409)
        endpoint, _ = subscription(request.data)
        Device.objects.filter(account=request.user, identity=hashlib.sha256(endpoint.encode()).hexdigest()).delete()
        return Response(status=204)


def enqueue(notice):
    enqueue_many([notice])


def enqueue_many(notices):
    # One set-based insert for persisted notices, preserving delivery scope and deduplication.
    ids = [notice.pk for notice in notices]
    if not ids:
        return
    with connection.cursor() as cursor:
        cursor.execute("""
            INSERT INTO native_delivery (device_id, notice_id, attempts, next_try, ticket)
            SELECT d.id, n.id, 0, CURRENT_TIMESTAMP, '' FROM native_notice n
            JOIN native_device d ON n.recipient_id IS NULL OR d.account_id=n.recipient_id
            JOIN native_account a ON a.id=d.account_id
            JOIN django_session s ON d.session_id=s.session_key
            WHERE n.id = ANY(%s) AND a.is_active AND s.expire_date>CURRENT_TIMESTAMP AND
                  (n.recipient_id IS NOT NULL OR a.role=n.audience)
            ON CONFLICT (device_id, notice_id) DO NOTHING
        """, [ids])


def enqueue_broadcast(notice):
    BroadcastFanout.objects.get_or_create(notice=notice)


@transaction.atomic
def fanout_one_batch():
    job = BroadcastFanout.objects.select_for_update(skip_locked=True, of=("self",)).select_related(
        "notice").order_by("notice_id").first()
    if job is None:
        return False
    device_ids = list(Device.objects.select_for_update(of=("self",)).filter(
        id__gt=job.last_device_id, registered__lte=job.notice.created_at,
        account__is_active=True, account__role=job.notice.audience,
        session__expire_date__gt=timezone.now(),
    ).order_by("id").values_list("id", flat=True)[:1000])
    Delivery.objects.bulk_create([
        Delivery(device_id=device_id, notice_id=job.notice_id, next_try=timezone.now())
        for device_id in device_ids
    ], ignore_conflicts=True)
    if len(device_ids) < 1000:
        job.delete()
    else:
        job.last_device_id = device_ids[-1]
        job.save(update_fields=["last_device_id"])
    return True


class NoRedirect(requests.Session):
    def request(self, method, url, **kwargs):
        kwargs["allow_redirects"] = False
        return super().request(method, url, **kwargs)


def dispatch(job):
    device = job.device
    sub = device.subscription
    with NoRedirect() as transport:
        if "expo" not in sub:
            if not settings.VAPID_PRIVATE_KEY:
                return "retry", ""
            try:
                response = webpush(sub, json.dumps({"notice": str(job.notice_id)}),
                    vapid_private_key=settings.VAPID_PRIVATE_KEY, vapid_claims={"sub": settings.VAPID_SUBJECT},
                    requests_session=transport, ttl=3600, timeout=8)
            except WebPushException as exc:
                if exc.response is not None and exc.response.status_code in (404, 410):
                    return "expired", ""
                if exc.response is None or exc.response.status_code == 429 or exc.response.status_code >= 500:
                    return "unavailable", ""
                return "retry", ""
            return ("done", "") if response.ok else ("retry", "")
        base = "https://exp.host/--/api/v2/push/"
        headers = {"Authorization": "Bearer " + settings.EXPO_ACCESS_TOKEN} if settings.EXPO_ACCESS_TOKEN else {}
        if job.ticket:
            res = transport.post(base + "getReceipts", json={"ids": [job.ticket]}, headers=headers, timeout=8)
            res.raise_for_status()
            result = res.json()["data"].get(job.ticket, {})
        else:
            res = transport.post(base + "send", headers=headers, timeout=8, json={"to": sub["expo"],
                "title": "حاضر", "body": "لديك تنبيه جديد", "data": {"notice": str(job.notice_id)}})
            res.raise_for_status()
            result = res.json()["data"]
            if result.get("status") == "ok" and result.get("id"):
                return "receipt", result["id"]
        if result.get("status") == "ok":
            return "done", ""
        if result.get("details", {}).get("error") == "DeviceNotRegistered":
            return "expired", ""
        return "retry", ""


@transaction.atomic
def process_one():
    job = Delivery.objects.select_for_update(skip_locked=True, of=("self",)).select_related(
        "device__session", "device__account", "notice").filter(next_try__lte=timezone.now()).order_by("next_try", "pk").first()
    if job is None:
        return False
    if job.device.session.expire_date <= timezone.now() or not job.device.account.is_active:
        job.device.delete()
        return True
    sub = job.device.subscription
    provider = "expo" if "expo" in sub else urlsplit(sub["endpoint"]).hostname
    circuit = PushCircuit(provider)
    if not circuit.allow():
        job.next_try = timezone.now() + timedelta(seconds=35)
        job.save(update_fields=["next_try"])
        return True
    try:
        outcome, ticket = dispatch(job)
    except (requests.ConnectionError, requests.Timeout):
        outcome, ticket = "unavailable", ""
    except requests.HTTPError as exc:
        code = exc.response.status_code if exc.response is not None else 503
        outcome, ticket = ("unavailable" if code == 429 or code >= 500 else "retry"), ""
    except (requests.RequestException, ValueError, TypeError, KeyError, AttributeError):
        outcome, ticket = "retry", ""
    circuit.record(outcome == "unavailable")
    if outcome == "expired":
        job.device.delete()
    elif outcome == "done" or job.attempts >= 9:
        job.delete()
    else:
        job.attempts += 1
        if ticket:
            job.ticket = ticket
        delay = 900 if job.ticket else min(3600, 30 * 2 ** job.attempts)
        job.next_try = timezone.now() + timedelta(seconds=delay)
        job.save(update_fields=["attempts", "ticket", "next_try"])
    return True
