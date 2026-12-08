"""Run via manage.py shell in disposable staging only."""

import os
from django.conf import settings
from native.models import Account, Record
from native.views import storage

restore = os.environ.get("VERIFY_RESTORE") == "1"
expected = (
    ("hader_restore", "hader-stage-restore-ci")
    if restore
    else ("hader_stage", "hader-stage-medical")
)
assert (settings.DATABASES["default"]["NAME"], settings.S3_BUCKET) == expected
if restore:
    row = Record.objects.get(patient__username="restore-fixture")
else:
    account = Account.objects.create_user("restore-fixture")
    row = Record.objects.create(patient=account, title="synthetic sample")
key = f"{row.patient_id}/{row.pk}"
if not restore:
    storage().put_object(Bucket=settings.S3_BUCKET, Key=key, Body=b"fixture bytes")
assert storage().get_object(Bucket=settings.S3_BUCKET, Key=key)["Body"].read() == b"fixture bytes"
