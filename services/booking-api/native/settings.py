"""Independent deployment. Only native.urls is mounted in this process."""
import os
from booking.settings import *  # noqa: F403

ROOT_URLCONF = "native.urls"
INSTALLED_APPS = ["django.contrib.auth", "django.contrib.contenttypes", "django.contrib.sessions",
                  "rest_framework", "native"]
MIDDLEWARE = ["django.middleware.security.SecurityMiddleware",
               "native.http.PrivateAPIResponses",
               "django.contrib.sessions.middleware.SessionMiddleware",
               "django.middleware.csrf.CsrfViewMiddleware",
               "django.contrib.auth.middleware.AuthenticationMiddleware",
               "native.security_audit.SecurityAudit",
               "native.admin_mfa.RequireAdminMFA",
               "native.mobile_surface.MobileAdminSurface"]
TEMPLATES = [{"BACKEND": "django.template.backends.django.DjangoTemplates", "APP_DIRS": True}]
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "handlers": {"security_audit": {"class": "logging.StreamHandler", "stream": "ext://sys.stdout"}},
    "loggers": {"hader.security_audit": {"handlers": ["security_audit"], "level": "INFO", "propagate": False}},
}

AUTH_USER_MODEL = "native.Account"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
DATABASES = {"default": {"ENGINE": "django.db.backends.postgresql",
    "NAME": os.environ["PGDATABASE"], "USER": os.environ["PGUSER"],
    "PASSWORD": os.environ["PGPASSWORD"], "HOST": os.environ["PGHOST"],
    "PORT": os.getenv("PGPORT", "5432"), "CONN_MAX_AGE": 30, "CONN_HEALTH_CHECKS": True}}
CACHES = {"default": {"BACKEND": "django.core.cache.backends.redis.RedisCache",
                     "LOCATION": os.environ["REDIS_URL"]}}
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": ["rest_framework.authentication.SessionAuthentication"],
    "DEFAULT_PERMISSION_CLASSES": ["native.permissions.CurrentMembership"],
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_PARSER_CLASSES": ["native.http.ObjectParser"],
    "DEFAULT_THROTTLE_RATES": {"anon": "12/min", "user": "240/min"},
    "DEFAULT_THROTTLE_CLASSES": ["rest_framework.throttling.AnonRateThrottle",
                                 "rest_framework.throttling.UserRateThrottle"],
    "NUM_PROXIES": 1,
}
SESSION_COOKIE_NAME = "hader_native_session"
SESSION_COOKIE_SAMESITE = "Strict"
CSRF_COOKIE_SAMESITE = "Strict"
# Forms use Django-generated tokens; mobile and browser API clients use /v2/session.
CSRF_COOKIE_HTTPONLY = True
AUTH_PASSWORD_VALIDATORS = [{"NAME": "django.contrib.auth.password_validation." + name}
    for name in ("MinimumLengthValidator", "CommonPasswordValidator", "NumericPasswordValidator",
                 "UserAttributeSimilarityValidator")]
S3_BUCKET = os.environ["S3_BUCKET"]
S3_ENDPOINT = os.environ.get("S3_ENDPOINT")
from .storage_owner import bucket_owner_parameters
S3_OWNER_PARAMETERS = bucket_owner_parameters(S3_ENDPOINT)
# API has no published port. The staging proxy overwrites this header.
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
# Mail remains in memory in disposable staging. Production SMTP is not configured.
EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
PASSWORD_RESET_TIMEOUT = 3600
if os.environ.get("SMTP_HOST"):
    EMAIL_BACKEND = "django.core.mail.backends.smtp.EmailBackend"
    EMAIL_HOST = os.environ["SMTP_HOST"]
    EMAIL_PORT = int(os.environ.get("SMTP_PORT", "587"))
    EMAIL_USE_TLS = os.environ.get("SMTP_STARTTLS", "1") == "1"
    EMAIL_HOST_USER = os.environ.get("SMTP_USERNAME", "")
    EMAIL_HOST_PASSWORD = os.environ.get("SMTP_PASSWORD", "")
    EMAIL_TIMEOUT = 10
    DEFAULT_FROM_EMAIL = os.environ["SMTP_FROM"]

VAPID_PRIVATE_KEY = os.environ.get("VAPID_PRIVATE_KEY", "")
VAPID_SUBJECT = os.environ.get("VAPID_SUBJECT", "mailto:staging@example.invalid")
EXPO_ACCESS_TOKEN = os.environ.get("EXPO_ACCESS_TOKEN", "")
AUTHENTICATION_BACKENDS = ["native.authentication.PortalBackend"]
from django.conf.global_settings import PASSWORD_HASHERS as DJANGO_HASHERS
PASSWORD_HASHERS = [*DJANGO_HASHERS, "native.authentication.LegacyBCrypt"]

HADER_STAGE_PORTALS = os.environ.get("HADER_STAGE_PORTALS") == "1"
# Only an isolated TLS staging audit opts into the production HSTS policy.
if HADER_STAGE_PORTALS and os.environ.get("HADER_STAGE_HSTS_SECONDS") == "31536000":
    SECURE_HSTS_SECONDS = 31536000
HADER_MOBILE_ADMIN_ONLY = os.environ.get("HADER_MOBILE_ADMIN_ONLY", "0") == "1"
HADER_NATIVE_ONBOARDING_ONLY = os.environ.get("HADER_NATIVE_ONBOARDING_ONLY", "0") == "1"
HADER_ARCHIVED_EMERGENCY_TESTS = os.environ.get("HADER_ARCHIVED_EMERGENCY_TESTS") == "1"


HADER_ADMIN_MFA_REQUIRED = os.environ.get("HADER_ADMIN_MFA_REQUIRED") == "1"
HADER_ADMIN_MFA_KEY = os.environ.get("HADER_ADMIN_MFA_KEY", "")
if HADER_ADMIN_MFA_REQUIRED:
    from cryptography.fernet import Fernet
    from django.core.exceptions import ImproperlyConfigured
    try:
        Fernet(HADER_ADMIN_MFA_KEY)
    except (TypeError, ValueError) as exc:
        raise ImproperlyConfigured("HADER_ADMIN_MFA_KEY is required for admin MFA.") from exc

# Use a private scanner socket network. A configured scanner must approve uploads.
MEDICAL_CLAMAV_HOST = os.environ.get("MEDICAL_CLAMAV_HOST", "")
MEDICAL_CLAMAV_PORT = int(os.environ.get("MEDICAL_CLAMAV_PORT", "3310"))

if os.environ.get("HADER_PRODUCTION") == "1":
    from urllib.parse import urlsplit
    from django.core.exceptions import ImproperlyConfigured

    if HADER_ARCHIVED_EMERGENCY_TESTS:
        raise ImproperlyConfigured("Archived emergency tests cannot be enabled in production.")
    if not HADER_MOBILE_ADMIN_ONLY or not HADER_NATIVE_ONBOARDING_ONLY:
        raise ImproperlyConfigured("Production requires the mobile-only administration and onboarding surface.")
    if HADER_STAGE_PORTALS or not HADER_ADMIN_MFA_REQUIRED or not MEDICAL_CLAMAV_HOST:
        raise ImproperlyConfigured("Production requires enforced MFA and attachment scanning.")
    if not S3_ENDPOINT or urlsplit(S3_ENDPOINT).scheme != "https":
        raise ImproperlyConfigured("Production storage requires HTTPS.")
    if EMAIL_BACKEND != "django.core.mail.backends.smtp.EmailBackend" or not EMAIL_USE_TLS:
        raise ImproperlyConfigured("Production mail requires SMTP with STARTTLS.")
    MIDDLEWARE += ["django.middleware.clickjacking.XFrameOptionsMiddleware"]
    SECURE_HSTS_SECONDS = 31536000
    # Apply HSTS to the configured HADER host. Preload and subdomain policy are operator decisions.
    SILENCED_SYSTEM_CHECKS = ["security.W005", "security.W021"]
    SECURE_SSL_REDIRECT = True

# Optional, disabled until both signed apps and server credentials are configured.
HADER_PLAY_INTEGRITY_ENABLED = os.environ.get('HADER_PLAY_INTEGRITY_ENABLED') == '1'
HADER_PLAY_INTEGRITY_SERVICE_ACCOUNT_FILE = os.environ.get('HADER_PLAY_INTEGRITY_SERVICE_ACCOUNT_FILE', '')
HADER_PLAY_PATIENT_SIGNING_DIGESTS = tuple(x.strip() for x in os.environ.get('HADER_PLAY_PATIENT_SIGNING_DIGESTS', '').split(',') if x.strip())
HADER_PLAY_PRO_SIGNING_DIGESTS = tuple(x.strip() for x in os.environ.get('HADER_PLAY_PRO_SIGNING_DIGESTS', '').split(',') if x.strip())
