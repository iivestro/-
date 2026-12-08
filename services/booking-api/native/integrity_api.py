"""Opt-in Play Integrity verification. Does not yet gate medical APIs."""

import json
from pathlib import Path

from django.conf import settings
from rest_framework import serializers
from rest_framework.exceptions import NotFound, PermissionDenied
from rest_framework.response import Response
from rest_framework.throttling import UserRateThrottle
from rest_framework.views import APIView

from .device_integrity import (
    CHALLENGE_TTL,
    IntegrityDenied,
    IntegrityUnavailable,
    consume_challenge,
    digest,
    issue_challenge,
    valid_digest,
    verify_google_play,
)

PATIENT = "com.hader.patient"
PRO = "com.hader.pro"
PRO_ROLES = frozenset(
    {"doctor", "center_doctor", "medical_center", "representative", "home_service_provider"}
)
# Only a session check is supported by this route. A future sensitive-operation
# gate must derive its operation hash from the actual server request.
OPERATION = digest("hader:mobile:session-integrity:v1")


class IntegrityThrottle(UserRateThrottle):
    scope = "mobile_integrity"
    rate = "6/min"


class PlayChallengeForm(serializers.Serializer):
    app_id = serializers.ChoiceField(choices=[PATIENT, PRO])


class PlayProofForm(PlayChallengeForm):
    nonce = serializers.RegexField(r"^[A-Za-z0-9_-]{43}$")
    token = serializers.CharField(max_length=32768, trim_whitespace=False, write_only=True)


def configuration():
    if not settings.HADER_PLAY_INTEGRITY_ENABLED:
        raise NotFound()
    try:
        with Path(settings.HADER_PLAY_INTEGRITY_SERVICE_ACCOUNT_FILE).open(
            encoding="utf-8"
        ) as source:
            credentials = json.loads(source.read(65537))
        signing = {
            PATIENT: settings.HADER_PLAY_PATIENT_SIGNING_DIGESTS,
            PRO: settings.HADER_PLAY_PRO_SIGNING_DIGESTS,
        }
        if not isinstance(credentials, dict) or not all(
            isinstance(credentials.get(key), str) and credentials[key]
            for key in ("client_email", "private_key")
        ):
            raise ValueError()
        if not all(values and all(valid_digest(x) for x in values) for values in signing.values()):
            raise ValueError()
    except (OSError, ValueError, TypeError) as exc:
        raise IntegrityUnavailable("Integrity configuration unavailable") from exc
    return credentials, signing


def scope(request, app_id):
    role = request.user.role
    if not ((app_id == PATIENT and role == "patient") or (app_id == PRO and role in PRO_ROLES)):
        raise PermissionDenied()
    if not request.session.session_key:
        raise PermissionDenied()
    return (request.user.pk, request.session.session_key, app_id, "android-check", OPERATION)


class PlayChallenge(APIView):
    throttle_classes = [UserRateThrottle, IntegrityThrottle]

    def post(self, request):
        try:
            configuration()
            form = PlayChallengeForm(data=request.data)
            form.is_valid(raise_exception=True)
            challenge = issue_challenge(*scope(request, form.validated_data["app_id"]))
            return Response(
                {
                    "nonce": challenge.nonce,
                    "request_hash": challenge.request_hash,
                    "expires_in": CHALLENGE_TTL,
                }
            )
        except IntegrityUnavailable:
            return Response({"detail": "Integrity verification unavailable."}, status=503)


class PlayProof(APIView):
    throttle_classes = [UserRateThrottle, IntegrityThrottle]

    def post(self, request):
        try:
            credentials, signing = configuration()
            form = PlayProofForm(data=request.data)
            form.is_valid(raise_exception=True)
            data = form.validated_data
            request_hash = consume_challenge(data["nonce"], *scope(request, data["app_id"]))
            verified = verify_google_play(
                data["token"], data["app_id"], request_hash, signing[data["app_id"]], credentials
            )
            if verified is not True:
                raise IntegrityDenied("Integrity verdict denied")
            # This response is informational. No persistent trust or authorization is granted.
            return Response({"verified": True})
        except IntegrityDenied:
            return Response({"detail": "Integrity verification denied."}, status=403)
        except IntegrityUnavailable:
            return Response({"detail": "Integrity verification unavailable."}, status=503)
