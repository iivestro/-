"""Create and verify synthetic k6 identities in a fresh disposable Compose database."""
import json
import os
import re
import secrets
from datetime import datetime, time, timedelta

from django.conf import settings
from django.db import transaction
from django.test import Client

from booking.contracts import BAGHDAD
from native.models import Account, Appointment, Clinic, Notice, Shift


TOTAL = 160
PREFIX = os.environ["HADER_K6_PREFIX"]
if (settings.DATABASES["default"]["NAME"] != "hader_stage"
        or not re.fullmatch(r"hader-k6-[0-9a-f]{12}", PREFIX)):
    raise RuntimeError("An isolated k6 Compose database is required.")


def account(label, role):
    name = f"{PREFIX}-{label}"
    return Account.objects.create_user(
        username=name, email=f"{name}@staging.invalid", password=secrets.token_urlsafe(36),
        full_name="Synthetic k6 " + label, role=role,
    )


def patient_session(patient, clinic, day):
    client = Client()
    client.force_login(patient)
    response = client.get("/v2/session", secure=True, HTTP_HOST="localhost")
    if response.status_code != 200:
        raise RuntimeError("Could not initialize a synthetic session.")
    user = response.json()
    if user["role"] != "patient" or user["account"]["id"] != str(patient.pk):
        raise RuntimeError("Synthetic session identity mismatch.")
    return {
        "session": client.cookies[settings.SESSION_COOKIE_NAME].value,
        "csrf": client.cookies["csrftoken"].value,
        "patient": str(patient.pk), "clinic": str(clinic.pk), "day": day.isoformat(),
    }


@transaction.atomic
def create():
    if Account.objects.exists():
        raise RuntimeError("Refusing to seed a non-empty database.")
    day = datetime.now(BAGHDAD).date() + timedelta(days=1)
    clinics = []
    for index in range(16):
        doctor = account(f"doctor-{index}", "doctor")
        clinic = Clinic.objects.create(doctor=doctor, daily_limit=25)
        Shift.objects.bulk_create([
            Shift(clinic=clinic, weekday=weekday, starts=time(0), ends=time(23, 59))
            for weekday in range(7)
        ])
        clinics.append(clinic)
    sentinel = Appointment.objects.create(
        patient=account("sentinel", "patient"), clinic=clinics[0], requested_date=day,
        status="pending", notes="Synthetic protected booking",
    )
    sessions = [
        patient_session(account(f"patient-{index}", "patient"), clinics[index % 16], day)
        for index in range(TOTAL)
    ]
    return {"protected": str(sentinel.pk), "sessions": sessions}


def verify():
    accounts = Account.objects.filter(username__startswith=PREFIX + "-")
    assert accounts.count() == TOTAL + 17
    assert Account.objects.count() == accounts.count()
    protected = Appointment.objects.get(patient__username=PREFIX + "-sentinel")
    assert protected.status == "pending" and protected.appointment_at is None
    assert protected.notes == "Synthetic protected booking"
    assert not protected.rejection_reason and not protected.cancellation_reason
    bookings = Appointment.objects.filter(patient__username__startswith=PREFIX + "-patient-")
    assert bookings.count() == TOTAL
    assert bookings.filter(status="cancelled", notes="Synthetic k6 booking").count() == TOTAL
    assert bookings.values("patient_id").distinct().count() == TOTAL
    assert Appointment.objects.count() == TOTAL + 1
    patients = accounts.filter(role="patient").exclude(username=PREFIX + "-sentinel")
    doctors = accounts.filter(role="doctor")
    cancellations = Notice.objects.filter(body="تم إلغاء موعدك", recipient__in=patients)
    provider_cancellations = Notice.objects.filter(body="ألغى المراجع موعد الحجز",
                                                   recipient__in=doctors)
    assert cancellations.count() == TOTAL
    assert cancellations.values("recipient_id").distinct().count() == TOTAL
    assert provider_cancellations.count() == TOTAL
    assert Notice.objects.filter(body="طلب حجز جديد", recipient__in=doctors).count() == TOTAL
    assert Notice.objects.count() == TOTAL * 3
    return {"synthetic_accounts": accounts.count(), "created_and_cancelled": TOTAL,
            "protected_booking_unchanged": True, "cancellation_notices_verified": TOTAL * 2}


if os.getenv("HADER_K6_VALIDATE") == "1":
    print(json.dumps(verify()))
else:
    print(json.dumps(create()))
