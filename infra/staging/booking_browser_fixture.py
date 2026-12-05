"""Synthetic clinician fixture for the disposable browser acceptance run."""
import os
from datetime import time

from native.models import Account, Clinic, Shift

doctor = Account.objects.create_user(
    username="booking-browser@staging.invalid",
    password=os.environ["HADER_TEST_CLINICIAN_PASSWORD"],
    role="doctor",
    full_name="طبيب الحجز التجريبي",
)
clinic = Clinic.objects.create(doctor=doctor, daily_limit=4)
Shift.objects.bulk_create(
    Shift(clinic=clinic, weekday=day, starts=time(0), ends=time(23, 59, 59))
    for day in range(7)
)

# Dedicated emergency fixture; no real accounts or medical images.
from io import BytesIO
from PIL import Image
from native.models import EmergencyChat, ChatMessage, ChatImage
Account.objects.create_user(
    username="emergency-browser@staging.invalid",
    password=os.environ["HADER_TEST_EMERGENCY_PASSWORD"],
    role="emergency_doctor",
    full_name="طبيب الطوارئ التجريبي",
)
chat = EmergencyChat.objects.create(visitor_name="محادثة طوارئ اصطناعية")
message = ChatMessage.objects.create(chat=chat, body="رسالة طوارئ اصطناعية",
                                     sender_type="visitor")
buffer = BytesIO()
Image.new("RGB", (2, 2), "white").save(buffer, format="PNG")
ChatImage.objects.create(message=message, mime="image/png", content=buffer.getvalue())
