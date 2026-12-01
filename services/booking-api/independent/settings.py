"""Offline independent-core candidate. Never use this settings module on a public server."""
import os
from pathlib import Path
from booking.settings import *

if os.environ.get("HADER_INDEPENDENT_MODE") != "synthetic-local-only":
    raise RuntimeError("Independent core is restricted to synthetic local development")

BASE_DIR = Path(__file__).resolve().parent.parent
ALLOWED_HOSTS = ["localhost", "127.0.0.1", "testserver"]
ROOT_URLCONF = "independent.urls"
INSTALLED_APPS = [
    "django.contrib.auth", "django.contrib.contenttypes", "django.contrib.sessions",
    "independent",
]
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
]
DATABASES = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:"}}
AUTH_USER_MODEL = "independent.Account"
AUTHENTICATION_BACKENDS = ["django.contrib.auth.backends.ModelBackend"]
# The test database, passwords and sessions are isolated from every existing account.
PASSWORD_HASHERS = ["django.contrib.auth.hashers.PBKDF2PasswordHasher"]
SESSION_ENGINE = "django.contrib.sessions.backends.db"
SESSION_COOKIE_NAME = "hader_independent_session"
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Strict"
SESSION_COOKIE_SECURE = True
SESSION_COOKIE_AGE = 3600
CSRF_COOKIE_NAME = "hader_independent_csrf"
CSRF_COOKIE_SECURE = True
CSRF_COOKIE_SAMESITE = "Strict"
CSRF_FAILURE_VIEW = "independent.views.csrf_failure"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
DATA_UPLOAD_MAX_MEMORY_SIZE = 16384
FILE_UPLOAD_MAX_MEMORY_SIZE = 262144
# No real media root is configured. Tests must supply a temporary private directory.
HADER_PRIVATE_ROOT = ""


# Disposable PostgreSQL service in CI only. No connection string from user or production.
if os.environ.get("HADER_TEST_POSTGRES") == "1":
    if os.environ.get("GITHUB_ACTIONS") != "true":
        raise RuntimeError("PostgreSQL test mode requires isolated CI")
    DATABASES = {"default": {"ENGINE": "django.db.backends.postgresql",
        "NAME": "hader_independent_ci", "USER": "hader_ci", "PASSWORD": "synthetic-ci-db-only",
        "HOST": "127.0.0.1", "PORT": "5432",
        "TEST": {"NAME": "test_hader_independent_ci"}}}

# Required by Django's local live-server static/media handlers; no private root exposed.
STATIC_URL = "/unused-static/"
MEDIA_URL = "/unused-media/"
