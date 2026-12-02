"""Copy and verify a bounded medical file in an exclusively owned rehearsal bucket."""
import hashlib
from contextlib import contextmanager
from pathlib import Path
from uuid import uuid4
from django.conf import settings
from django.test.utils import override_settings
from .models import Account, Record
from .views import storage


@contextmanager
def rehearsal_bucket():
    if settings.S3_BUCKET != "hader-stage-medical":
        raise ValueError("Isolated staging storage required")
    target = "hader-stage-transfer-" + uuid4().hex
    s3 = storage()
    s3.create_bucket(Bucket=target)
    try:
        with override_settings(S3_BUCKET=target):
            yield
    finally:
        for page in s3.get_paginator("list_objects_v2").paginate(Bucket=target):
            for item in page.get("Contents", []):
                s3.delete_object(Bucket=target, Key=item["Key"])
        s3.delete_bucket(Bucket=target)


def import_record(row, root):
    if root is None or not settings.S3_BUCKET.startswith("hader-stage-transfer-"):
        raise ValueError("Medical files require an isolated rehearsal bucket and an export directory")
    owner = Account.objects.get(pk=row["patient_id"], role="patient")
    parts = row["file_path"].split("/")
    if parts[0] != str(owner.pk) or len(parts) < 2 or any(p in ("", ".", "..") for p in parts):
        raise ValueError("Invalid source object path")
    root = Path(root).resolve(strict=True)
    path = root.joinpath(*parts).resolve(strict=True)
    if not path.is_relative_to(root / str(owner.pk)) or not path.is_file():
        raise ValueError("Invalid source object")
    if not 0 < row["file_size"] <= 10 * 1024**2 or path.stat().st_size != row["file_size"]:
        raise ValueError("Medical file size mismatch")
    if row["mime_type"] not in ("application/pdf", "image/jpeg", "image/png", "image/webp"):
        raise ValueError("Unsupported medical file type")
    record = Record(id=row["id"], patient=owner, title=row["title"], file_name=row["file_name"],
                    record_date=row["record_date"], mime_type=row["mime_type"], file_size=row["file_size"])
    record.full_clean()
    record.save(force_insert=True)
    Record.objects.filter(pk=record.pk).update(created_at=row["created_at"])
    key = f"{owner.pk}/{record.pk}"
    content = path.read_bytes()
    expected = hashlib.sha256(content).hexdigest()
    if row.get("sha256", expected) != expected:
        raise ValueError("Export digest mismatch")
    s3 = storage()
    s3.put_object(Bucket=settings.S3_BUCKET, Key=key, Body=content, ContentType=record.mime_type)
    with s3.get_object(Bucket=settings.S3_BUCKET, Key=key)["Body"] as body:
        if hashlib.sha256(body.read()).hexdigest() != expected:
            raise ValueError("Restored medical file digest mismatch")
