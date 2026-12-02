from native.models import Account, HomeProvider
for email, role, password, name in (
    ("+9647700000181", "patient", "Synthetic-Home-Patient-724!", "Synthetic Home Patient"),
    ("lab-home@staging.invalid", "home_service_provider", "Synthetic-Home-Lab-724!", "Synthetic Home Lab"),
    ("nurse-home@staging.invalid", "home_service_provider", "Synthetic-Home-Nurse-724!", "Synthetic Home Nurse"),
):
    account = Account.objects.create_user(email, role=role, password=password, full_name=name, governorate="Najaf")
    if role == "home_service_provider":
        HomeProvider.objects.create(account=account, kind="lab" if email.startswith("lab-") else "nurse_male")
