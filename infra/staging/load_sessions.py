"""Issue local synthetic sessions for the isolated read benchmark."""

import os
import tempfile
from pathlib import Path
from datetime import time, timedelta

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from django.conf import settings
from django.test import Client
from django.utils.timezone import localdate

from native.models import Account, Clinic, Shift


count = int(os.environ.get("HADER_LOAD_SESSIONS", "120"))
mixed = os.environ.get("HADER_LOAD_MIXED") == "1"
if settings.DATABASES["default"]["NAME"] != "hader_stage" or not 1 <= count <= (
    4096 if mixed else 10000
):
    raise RuntimeError(
        "A disposable staging database and a bounded number of sessions are required."
    )

usernames = [f"fixture-{index}" for index in range(1, count + 1)]
users = Account.objects.filter(
    username__in=usernames, role="patient", password="!", is_active=True
).order_by("username")
if users.count() != count:
    raise RuntimeError("Load fixtures are missing or have been changed.")
clinics = []
if mixed:
    for index in range(16):
        doctor = Account.objects.create_user(
            f"load-clinic-{index}", role="doctor", full_name="Synthetic load clinic"
        )
        clinic = Clinic.objects.create(doctor=doctor, daily_limit=count)
        Shift.objects.bulk_create(
            [
                Shift(clinic=clinic, weekday=day, starts=time(0), ends=time(23, 59))
                for day in range(7)
            ]
        )
        clinics.append(clinic.pk)
    appointment_day = localdate() + timedelta(days=1)

# The private file is transferred directly to the benchmark, never to stdout.
directory = Path(os.environ["HADER_LOAD_OUTPUT_DIR"])
if directory.parent != Path(tempfile.gettempdir()) or not directory.name.startswith("hader-load."):
    raise RuntimeError("A private benchmark directory is required.")
if not directory.is_dir() or directory.is_symlink() or directory.stat().st_mode & 0o077:
    raise RuntimeError("Benchmark directory must be private.")
output = directory / "sessions"


def fixture_row(*values):
    return " ".join(str(value) for value in values) + "\n"


key = bytes.fromhex(os.environ["HADER_LOAD_ENVELOPE_KEY"])
if len(key) != 32:
    raise RuntimeError("Invalid benchmark envelope key")
rows = []
for index, account in enumerate(users.iterator()):
    browser = Client()
    browser.force_login(account)
    session = browser.cookies[settings.SESSION_COOKIE_NAME].value
    if mixed:
        response = browser.get("/v2/session", secure=True, HTTP_HOST="localhost")
        if response.status_code != 200 or response.json()["role"] != "patient":
            raise RuntimeError("Could not initialize a synthetic write session.")
        rows.append(
            fixture_row(
                session,
                browser.cookies["csrftoken"].value,
                clinics[index % len(clinics)],
                appointment_day,
            )
        )
    else:
        rows.append(fixture_row(session))

nonce = os.urandom(12)
sealed = AESGCM(key).encrypt(nonce, "".join(rows).encode("utf-8"), b"hader-load-v1")
with output.open("xb") as envelope:
    os.chmod(output, 0o600)
    envelope.write(nonce + sealed)
