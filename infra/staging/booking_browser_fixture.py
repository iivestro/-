"""Synthetic clinician fixture for the disposable browser acceptance run."""
from datetime import time

from native.models import Account, Clinic, Shift

doctor = Account.objects.create_user(
    username="booking-browser@staging.invalid",
    password="Synthetic-Stage-Clinician-724!",
    role="doctor",
    full_name="طبيب الحجز التجريبي",
)
clinic = Clinic.objects.create(doctor=doctor, daily_limit=4)
Shift.objects.bulk_create(
    Shift(clinic=clinic, weekday=day, starts=time(0), ends=time(23, 59, 59))
    for day in range(7)
)
