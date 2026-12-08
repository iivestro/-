"""Create synthetic directory entries before testing the original admin page."""

from native.models import Account, Contact, RepresentativeProfile

for index, status in enumerate(("pending", "pending_email")):
    account = Account.objects.create_user(
        f"rep-admin-browser-{index}@staging.invalid",
        password="Synthetic-Rep-Admin-Browser-724!",
        role="representative",
        full_name=f"Synthetic Directory Rep {index}",
        governorate="Najaf",
        is_active=False,
    )
    Contact.objects.create(account=account, phone=f"0770000035{index}")
    RepresentativeProfile.objects.create(
        account=account,
        employer_type="company",
        employer_name="Synthetic <office>",
        status=status,
    )
