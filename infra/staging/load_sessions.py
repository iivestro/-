"""Issue local synthetic sessions for the isolated read benchmark."""

import os
import sys
from datetime import time, timedelta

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

# The benchmark consumes this private pipe, not application or terminal logs.
if sys.stdout.isatty():
    raise RuntimeError("Redirect synthetic credentials into a private benchmark file.")


def write_fixture_row(*values):
    row = " ".join(str(value) for value in values) + "\n"
    sys.stdout.write(row)


for index, account in enumerate(users.iterator()):
    browser = Client()
    browser.force_login(account)
    session = browser.cookies[settings.SESSION_COOKIE_NAME].value
    if mixed:
        response = browser.get("/v2/session", secure=True, HTTP_HOST="localhost")
        if response.status_code != 200 or response.json()["role"] != "patient":
            raise RuntimeError("Could not initialize a synthetic write session.")
        write_fixture_row(
            session,
            browser.cookies["csrftoken"].value,
            clinics[index % len(clinics)],
            appointment_day,
        )
    else:
        write_fixture_row(session)
