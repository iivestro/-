import os

SECRET_KEY = os.environ["DJANGO_SECRET_KEY"]
DEBUG = False
ALLOWED_HOSTS = [
    v.strip()
    for v in os.environ.get("HADER_ALLOWED_HOSTS", "localhost,127.0.0.1").split(",")
    if v.strip()
]
ROOT_URLCONF = "booking.urls"
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
]
INSTALLED_APPS: list[str] = []
DATA_UPLOAD_MAX_MEMORY_SIZE = 200000  # Per-route bounds are enforced in views.
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = "no-referrer"
SESSION_COOKIE_SECURE = True
CSRF_COOKIE_SECURE = True
USE_TZ = True
TIME_ZONE = "Asia/Baghdad"
