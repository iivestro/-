"""Isolated, booking-only trial. Never import this module for a live deployment."""
import os
from urllib.parse import unquote, urlsplit

from django.core.exceptions import ImproperlyConfigured

if os.environ.get("HADER_HOSTED_DEMO") != "1" or os.environ.get("HADER_STAGE_PORTALS") != "1":
    raise ImproperlyConfigured("The hosted demo must be enabled explicitly.")
host = os.getenv("RENDER_EXTERNAL_HOSTNAME", "")
database = urlsplit(os.environ["DEMO_DATABASE_URL"])
if (not host.endswith(".onrender.com") or database.scheme != "postgresql"
        or database.path != "/hader_demo" or not database.hostname or not database.username):
    raise ImproperlyConfigured("This demo requires its own Render hostname and hader_demo database.")
if any(len(os.environ.get(key, "")) < 24 for key in ["HADER_DEMO_GATE", "HADER_DEMO_CLINICIAN_PASSWORD"]):
    raise ImproperlyConfigured("Provide independent, high-entropy demo credentials.")

os.environ.update(
    PGHOST=database.hostname, PGPORT=str(database.port or 5432), PGDATABASE="hader_demo",
    PGUSER=unquote(database.username), PGPASSWORD=unquote(database.password or ""),
    S3_BUCKET="disabled-hosted-demo",
    HADER_ALLOWED_HOSTS=f"{host},localhost,127.0.0.1",
)

from native.settings import *  # noqa: E402,F403

ROOT_URLCONF = "native.render_demo"
MIDDLEWARE = ["native.render_demo.DemoAccess", *MIDDLEWARE]  # noqa: F405
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
LOGGING = {"version": 1, "disable_existing_loggers": False}
