import os
from datetime import datetime, time

from booking.contracts import BAGHDAD
from native.models import Account, HomeProvider, HomeRequest

for email, role, password, name in (
    ("+9647700000181", "patient", os.environ["HADER_CI_HOME_PATIENT_PASSWORD"], "Synthetic Home Patient"),
    (
        "lab-home@staging.invalid",
        "home_service_provider",
        os.environ["HADER_CI_HOME_LAB_PASSWORD"],
        "Synthetic Home Lab",
    ),
    (
        "nurse-home@staging.invalid",
        "home_service_provider",
        os.environ["HADER_CI_HOME_NURSE_PASSWORD"],
        "Synthetic Home Nurse",
    ),
):
    account = Account.objects.create_user(
        email, role=role, password=password, full_name=name, governorate="Najaf"
    )
    if role == "home_service_provider":
        HomeProvider.objects.create(
            account=account, kind="lab" if email.startswith("lab-") else "nurse_male"
        )

other = Account.objects.create_user("home-queue-other", full_name="Other synthetic patient")
lab = HomeProvider.objects.get(account__username="lab-home@staging.invalid")
HomeRequest.objects.create(
    patient=other,
    provider=lab,
    description="Private preceding appointment",
    status="confirmed",
    arrival=datetime.combine(datetime.now(BAGHDAD).date(), time(11), BAGHDAD),
)
