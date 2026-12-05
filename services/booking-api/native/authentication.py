from django.contrib.auth.backends import ModelBackend
from .models import Account


class PortalBackend(ModelBackend):
    def authenticate(self, request, username=None, password=None, **kwargs):
        account = super().authenticate(request, username=username, password=password, **kwargs)
        if account or not username or not password or len(username) > 150:
            return account
        if "@" in username or username.startswith(("+", "07")):
            return None
        matches = list(Account.objects.filter(role="patient", full_name__iexact=" ".join(username.split()))[:2])
        # Ambiguous names must use the unique phone identifier. Never hash a password
        # against an attacker-selected list of accounts.
        if len(matches) != 1:
            return None
        user = matches[0]
        return user if user.check_password(password) and self.user_can_authenticate(user) else None


from django.contrib.auth.hashers import BCryptPasswordHasher


class LegacyBCrypt(BCryptPasswordHasher):
    def verify(self, password, encoded):
        # Historical bcrypt accepts at most 72 UTF-8 bytes. Avoid logging or
        # changing credentials on overlong input; such accounts need recovery.
        if len(password.encode("utf-8")) > 72:
            return False
        return super().verify(password, encoded)
