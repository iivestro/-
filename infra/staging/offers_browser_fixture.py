import os
from native.models import Account

# These accounts exist only inside the disposable CI database.
Account.objects.create_user("offers-admin@staging.invalid", password=os.environ["HADER_TEST_OFFERS_ADMIN_PASSWORD"],
                            role="admin", full_name="Synthetic offers admin")
Account.objects.create_user("+9647700000133", password=os.environ["HADER_TEST_OFFERS_PATIENT_PASSWORD"],
                            role="patient", full_name="Synthetic offers patient")
Account.objects.create_user("directory-center@staging.invalid", role="medical_center",
                            full_name="Synthetic directory center")
