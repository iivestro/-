"""Server-only integrity primitives; do not use a local risk hint as attestation.

The optional Play verification route uses these primitives. No medical API
permission depends on the result until signed-device integration is validated.
"""

import base64
import hashlib
import hmac
import json
import re
import secrets
import time
from dataclasses import dataclass

import requests
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from django.core.cache import cache

PACKAGES = frozenset({"com.hader.patient", "com.hader.pro"})
CHALLENGE_TTL = 120
OAUTH_URL = "https://oauth2.googleapis.com/token"
PLAY_SCOPE = "https://www.googleapis.com/auth/playintegrity"


class IntegrityDenied(ValueError):
    """A missing or invalid integrity proof; never includes the token."""


class IntegrityUnavailable(RuntimeError):
    """Provider/configuration failure; never includes credentials."""


def b64url(data):
    return base64.urlsafe_b64encode(data).decode("ascii").rstrip("=")


def digest(value):
    return b64url(hashlib.sha256(value.encode("utf-8")).digest())


def canonical(data):
    return json.dumps(data, sort_keys=True, separators=(",", ":"), ensure_ascii=True)


def valid_digest(value):
    if not isinstance(value, str) or not re.fullmatch(r"[A-Za-z0-9_-]{43}", value):
        return False
    try:
        return b64url(base64.urlsafe_b64decode(value + "=")) == value
    except ValueError:
        return False


@dataclass(frozen=True)
class Challenge:
    nonce: str
    request_hash: str


def binding(account_id, session_key, app_id, purpose, operation_hash):
    if (
        not account_id
        or not session_key
        or app_id not in PACKAGES
        or purpose not in {"android-check", "apple-attest", "apple-assert"}
        or not valid_digest(operation_hash)
    ):
        raise IntegrityDenied("Invalid integrity scope")
    # Do not store the session cookie, account identifier or operation data in the cache.
    return digest(canonical([str(account_id), session_key, app_id, purpose, operation_hash]))


def issue_challenge(account_id, session_key, app_id, purpose, operation_hash):
    scope = binding(account_id, session_key, app_id, purpose, operation_hash)
    nonce = b64url(secrets.token_bytes(32))
    if not cache.add("hader:integrity:challenge:" + nonce, scope, timeout=CHALLENGE_TTL):
        raise IntegrityUnavailable("Could not issue integrity challenge")
    return Challenge(nonce, digest(canonical([nonce, scope])))


def consume_challenge(nonce, account_id, session_key, app_id, purpose, operation_hash):
    if not valid_digest(nonce):
        raise IntegrityDenied("Invalid challenge")
    scope = binding(account_id, session_key, app_id, purpose, operation_hash)
    key = "hader:integrity:challenge:" + nonce
    expected = cache.get(key)
    if not isinstance(expected, str) or not hmac.compare_digest(expected, scope):
        raise IntegrityDenied("Expired or mismatched challenge")
    # Redis cache.add is atomic. Consume before the external verification call.
    if not cache.add("hader:integrity:used:" + nonce, True, timeout=CHALLENGE_TTL):
        raise IntegrityDenied("Challenge already used")
    cache.delete(key)
    return digest(canonical([nonce, scope]))


def validate_play_verdict(decoded, package, request_hash, signing_digests, now_ms=None):
    """Only call with a response obtained from Google's authenticated decode API."""
    if package not in PACKAGES or not valid_digest(request_hash):
        raise IntegrityDenied("Invalid integrity scope")
    allowed = frozenset(signing_digests)
    if not allowed or not all(valid_digest(x) for x in allowed):
        raise IntegrityUnavailable("Signing identities not configured")
    try:
        verdict = decoded["tokenPayloadExternal"]
        request = verdict["requestDetails"]
        app = verdict["appIntegrity"]
        device = verdict["deviceIntegrity"]
        account = verdict["accountDetails"]
        timestamp = request["timestampMillis"]
        if not isinstance(timestamp, str) or not re.fullmatch(r"[0-9]{1,16}", timestamp):
            raise IntegrityDenied("Invalid timestamp")
        age = (int(time.time() * 1000) if now_ms is None else now_ms) - int(timestamp)
        certificates = app["certificateSha256Digest"]
        labels = device["deviceRecognitionVerdict"]
        if (
            request["requestPackageName"] != package
            or not isinstance(request["requestHash"], str)
            or not hmac.compare_digest(request["requestHash"], request_hash)
            or not -5000 <= age <= CHALLENGE_TTL * 1000
            or app["appRecognitionVerdict"] != "PLAY_RECOGNIZED"
            or app["packageName"] != package
            or not isinstance(certificates, list)
            or not certificates
            or not all(valid_digest(cert) and cert in allowed for cert in certificates)
            or not isinstance(labels, list)
            or "MEETS_DEVICE_INTEGRITY" not in labels
            or account["appLicensingVerdict"] != "LICENSED"
        ):
            raise IntegrityDenied("Integrity verdict denied")
    except (KeyError, TypeError, AttributeError) as exc:
        raise IntegrityDenied("Malformed integrity verdict") from exc
    return True


def _oauth_assertion(service_account, now):
    email = service_account["client_email"]
    if not isinstance(email, str) or not email.endswith(".gserviceaccount.com"):
        raise ValueError("Invalid service account")
    key = serialization.load_pem_private_key(
        service_account["private_key"].encode("ascii"), password=None
    )
    if not isinstance(key, rsa.RSAPrivateKey) or key.key_size < 2048:
        raise ValueError("Invalid service account key")
    header = b64url(canonical({"alg": "RS256", "typ": "JWT"}).encode("ascii"))
    claims = b64url(
        canonical(
            {"iss": email, "scope": PLAY_SCOPE, "aud": OAUTH_URL, "iat": now, "exp": now + 300}
        ).encode("ascii")
    )
    message = (header + "." + claims).encode("ascii")
    return (
        message.decode("ascii")
        + "."
        + b64url(key.sign(message, padding.PKCS1v15(), hashes.SHA256()))
    )


def verify_google_play(token, package, request_hash, signing_digests, service_account):
    """Decode through the fixed Google endpoints; never accept a client verdict.

    The service account is supplied only by the server secret manager. Callers
    must consume a session-bound challenge before invoking this function.
    """
    if (
        package not in PACKAGES
        or not valid_digest(request_hash)
        or not isinstance(token, str)
        or not 1 <= len(token) <= 32768
    ):
        raise IntegrityDenied("Invalid integrity token")
    try:
        assertion = _oauth_assertion(service_account, int(time.time()))
        oauth = requests.post(
            OAUTH_URL,
            data={
                "grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer",
                "assertion": assertion,
            },
            timeout=(3, 8),
            allow_redirects=False,
        )
        if oauth.status_code != 200:
            raise IntegrityUnavailable("Integrity authorization unavailable")
        access = oauth.json()["access_token"]
        if not isinstance(access, str) or not 1 <= len(access) <= 8192:
            raise IntegrityUnavailable("Integrity authorization unavailable")
        response = requests.post(
            "https://playintegrity.googleapis.com/v1/" + package + ":decodeIntegrityToken",
            headers={"Authorization": "Bearer " + access},
            json={"integrity_token": token},
            timeout=(3, 8),
            allow_redirects=False,
        )
        if response.status_code == 400:
            raise IntegrityDenied("Integrity token rejected")
        if response.status_code != 200:
            raise IntegrityUnavailable("Integrity provider unavailable")
        decoded = response.json()
    except IntegrityDenied:
        raise
    except (requests.RequestException, KeyError, ValueError, TypeError, AttributeError) as exc:
        raise IntegrityUnavailable("Integrity provider unavailable") from exc
    return validate_play_verdict(decoded, package, request_hash, signing_digests)
