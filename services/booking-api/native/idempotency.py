"""Optional retry keys for authenticated, transactional JSON creation endpoints."""
from base64 import urlsafe_b64encode
from datetime import timedelta
from functools import wraps
import json
import re

from cryptography.fernet import Fernet
from django.utils import timezone
from django.utils.crypto import salted_hmac
from rest_framework import serializers
from rest_framework.renderers import JSONRenderer
from rest_framework.response import Response

from .models import RequestReplay


def replayable_creation(operation):
    def decorate(handler):
        @wraps(handler)
        def handle(view, request):
            key = request.headers.get("Idempotency-Key")
            if key is None:
                return handler(view, request)
            if not request.user.is_authenticated or not re.fullmatch(r"[A-Za-z0-9_.:-]{16,128}", key):
                raise serializers.ValidationError("Invalid Idempotency-Key.")
            key_digest = salted_hmac("hader.idempotency.key", key, algorithm="sha256").hexdigest()
            payload = json.dumps(request.data, sort_keys=True, separators=(",", ":"))
            digest = salted_hmac("hader.idempotency.request", payload, algorithm="sha256").hexdigest()
            now = timezone.now()
            expires_at = now + timedelta(hours=24)
            replay, created = RequestReplay.objects.select_for_update().get_or_create(
                account=request.user, operation=operation, key_digest=key_digest,
                defaults={"request_digest": digest, "expires_at": expires_at, "encrypted_response": b""},
            )
            cipher = Fernet(urlsafe_b64encode(salted_hmac(
                "hader.idempotency.response", "v1", algorithm="sha256").digest()))
            if not created and replay.expires_at > now:
                if replay.request_digest != digest:
                    return Response({"detail": "Idempotency key already used for another request."}, status=409)
                body = json.loads(cipher.decrypt(bytes(replay.encrypted_response)))
                return Response(body, status=201, headers={"Idempotency-Replayed": "true"})
            response = handler(view, request)
            if response.status_code == 201:
                replay.request_digest = digest
                replay.expires_at = expires_at
                replay.encrypted_response = cipher.encrypt(JSONRenderer().render(response.data))
                replay.save(update_fields=["request_digest", "expires_at", "encrypted_response"])
            else:
                replay.delete()
            return response
        return handle
    return decorate
