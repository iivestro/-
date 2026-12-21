import base64
import binascii
import re
from datetime import timedelta

from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings
from django.contrib.auth import login, logout
from django.db import transaction
from django.utils import timezone
from django_otp.oath import TOTP

from .models import AdminAuthenticator


SESSION_KEY = "hader_admin_mfa"


def parse_authenticator_key(secret):
    encoded = secret.strip().upper().replace(" ", "")
    try:
        if len(encoded) != 32:
            raise ValueError
        return base64.b32decode(encoded)
    except (binascii.Error, ValueError) as exc:
        raise ValueError("Enter a 32-character Base32 secret.") from exc


def admin_cipher():
    return Fernet(settings.HADER_ADMIN_MFA_KEY)


@transaction.atomic
def verify_admin_token(account, token):
    if not isinstance(token, str) or not re.fullmatch(r"[0-9]{6}", token):
        return None
    device = AdminAuthenticator.objects.select_for_update().filter(account=account).first()
    now = timezone.now()
    if device is None or (device.retry_after and device.retry_after > now):
        return None
    try:
        key = admin_cipher().decrypt(bytes(device.encrypted_key))
    except InvalidToken:
        return None
    verifier = TOTP(key)
    if not verifier.verify(int(token), tolerance=1, min_t=device.last_step + 1):
        device.failed_attempts += 1
        if device.failed_attempts >= 5:
            device.failed_attempts = 0
            device.retry_after = now + timedelta(minutes=1)
        device.save(update_fields=["failed_attempts", "retry_after"])
        return None
    device.last_step = verifier.t()
    device.failed_attempts = 0
    device.retry_after = None
    device.save(update_fields=["last_step", "failed_attempts", "retry_after"])
    return str(device.revision)


def complete_login(request, account, token=None):
    if account.role == "emergency_doctor":
        return False
    revision = None
    if account.role == "admin" and settings.HADER_ADMIN_MFA_REQUIRED:
        revision = verify_admin_token(account, token)
        if revision is None:
            return False
    login(request, account)
    # An absolute deadline is retained through refreshes and writes. Admin
    # sessions are bounded more tightly; native users retain the existing 14-day
    # window. Neither setting lets cookie possession bypass MFA or revocation.
    lifetime = settings.HADER_ADMIN_SESSION_AGE if account.role == "admin" else settings.SESSION_COOKIE_AGE
    request.session.set_expiry(timezone.now() + timedelta(seconds=lifetime))
    request.session.pop(SESSION_KEY, None)
    if revision:
        request.session[SESSION_KEY] = revision
    return True


class RequireAdminMFA:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if settings.HADER_ADMIN_MFA_REQUIRED and request.user.is_authenticated and request.user.role == "admin":
            revision = request.session.get(SESSION_KEY)
            if not revision or not AdminAuthenticator.objects.filter(account=request.user, revision=revision).exists():
                # Session invalidation also revokes any devices owned by the session.
                logout(request)
        return self.get_response(request)
