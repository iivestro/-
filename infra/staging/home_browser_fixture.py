from datetime import datetime, time, timedelta

from booking.contracts import BAGHDAD
from native.models import Account, HomeProvider, HomeRequest
for email, role, password, name in (
    ("+9647700000181", "patient", "Synthetic-Home-Patient-724!", "Synthetic Home Patient"),
    ("lab-home@staging.invalid", "home_service_provider", "Synthetic-Home-Lab-724!", "Synthetic Home Lab"),
    ("nurse-home@staging.invalid", "home_service_provider", "Synthetic-Home-Nurse-724!", "Synthetic Home Nurse"),
):
    account = Account.objects.create_user(email, role=role, password=password, full_name=name, governorate="Najaf")
    if role == "home_service_provider":
        HomeProvider.objects.create(account=account, kind="lab" if email.startswith("lab-") else "nurse_male",
                                    services=["Synthetic lab service" if email.startswith("lab-") else "Synthetic nursing service"])

other = Account.objects.create_user("home-queue-other", full_name="Other synthetic patient")
lab = HomeProvider.objects.get(account__username="lab-home@staging.invalid")
HomeRequest.objects.create(patient=other, provider=lab, description="Private preceding appointment",
                           status="confirmed", arrival=datetime.combine((datetime.now(BAGHDAD) + timedelta(days=1)).date(), time(11), BAGHDAD))
