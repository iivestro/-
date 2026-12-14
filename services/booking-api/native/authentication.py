import re

from django.conf import settings
from django.contrib.auth.backends import ModelBackend
from django.contrib.auth.hashers import BCryptPasswordHasher
from .limits import allow_login_attempt
from .models import Account
from .provider_credentials import can_activate


class PortalBackend(ModelBackend):
    def user_can_authenticate(self, user):
        return super().user_can_authenticate(user) and can_activate(user)

    def get_user(self, user_id):
        # Fetch the current membership on the primary alongside the account.
        try:
            account = Account.objects.select_related("membership").get(pk=user_id)
        except Account.DoesNotExist:
            return None
        return account if self.user_can_authenticate(account) else None

    def authenticate(self, request, username=None, password=None, **kwargs):
        username = username if username is not None else kwargs.get(Account.USERNAME_FIELD)
        if not isinstance(username, str) or not isinstance(password, str) or not 0 < len(username) <= 150 or not 0 < len(password) <= 128:
            return None
        if not allow_login_attempt(username):
            if request is not None:
                request.hader_login_limited = True
            return None
        account = super().authenticate(request, username=username, password=password, **kwargs)
        if account and account.role == "patient" and settings.HADER_REQUIRE_POLICIES:
            if not re.fullmatch(r"\+9647[0-9]{9}", username):
                return None
        return account


class LegacyBCrypt(BCryptPasswordHasher):
    def verify(self, password, encoded):
        # Historical bcrypt accepts at most 72 UTF-8 bytes. Avoid logging or
        # changing credentials on overlong input; such accounts need recovery.
        if len(password.encode("utf-8")) > 72:
            return False
        return super().verify(password, encoded)
