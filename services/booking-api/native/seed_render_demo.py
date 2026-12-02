"""Create one synthetic doctor and schedule in the isolated demo database."""
import os
from datetime import time

from django.db import transaction

from native.models import Account, Clinic, Shift

if os.environ.get("DJANGO_SETTINGS_MODULE") != "native.render_demo_settings":
    raise RuntimeError("Do not run demo seeds outside the hosted demo.")

with transaction.atomic():
    doctor, _ = Account.objects.get_or_create(
        username="doctor@demo.invalid",
        defaults={"full_name": "طبيب حاضر التجريبي", "role": "doctor"},
    )
    password = os.environ["HADER_DEMO_CLINICIAN_PASSWORD"]
    if not doctor.check_password(password):
        doctor.set_password(password)
        doctor.save(update_fields=["password"])
    clinic, _ = Clinic.objects.get_or_create(doctor=doctor, defaults={"daily_limit": 4})
    for day in range(7):
        Shift.objects.get_or_create(
            clinic=clinic, weekday=day, starts=time(0), defaults={"ends": time(23, 59, 59)}
        )
