from django.contrib.auth.backends import ModelBackend
from django.contrib.auth.hashers import BCryptPasswordHasher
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
        account = super().authenticate(request, username=username, password=password, **kwargs)
        if account or not username or not password or len(username) > 150:
            return account
        if "@" in username or username.startswith(("+", "07")):
            return None
        matches = list(Account.objects.filter(role="patient", full_name__iexact=" ".join(username.split()))[:21])
        if len(matches) > 20:
            return None
        valid = [user for user in matches if user.check_password(password)]
        return valid[0] if len(valid) == 1 and self.user_can_authenticate(valid[0]) else None


class LegacyBCrypt(BCryptPasswordHasher):
    def verify(self, password, encoded):
        # Historical bcrypt accepts at most 72 UTF-8 bytes. Avoid logging or
        # changing credentials on overlong input; such accounts need recovery.
        if len(password.encode("utf-8")) > 72:
            return False
        return super().verify(password, encoded)
