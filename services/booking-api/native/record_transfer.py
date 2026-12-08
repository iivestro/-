"""Copy and verify a bounded medical file in an exclusively owned rehearsal bucket."""

import hashlib
from contextlib import contextmanager
from pathlib import Path
from uuid import uuid4
from django.conf import settings
from django.test.utils import override_settings
from .models import Account, Record
from .medical_files import document_mime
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
        for page in s3.get_paginator("list_objects_v2").paginate(
            Bucket=target, **settings.S3_OWNER_PARAMETERS
        ):
            for item in page.get("Contents", []):
                s3.delete_object(Bucket=target, Key=item["Key"], **settings.S3_OWNER_PARAMETERS)
        s3.delete_bucket(Bucket=target, **settings.S3_OWNER_PARAMETERS)


def import_record(row, root):
    if root is None or not settings.S3_BUCKET.startswith("hader-stage-transfer-"):
        raise ValueError(
            "Medical files require an isolated rehearsal bucket and an export directory"
        )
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
    content = path.read_bytes()
    expected = hashlib.sha256(content).hexdigest()
    if row.get("sha256", expected) != expected:
        raise ValueError("Export digest mismatch")
    if document_mime(content) != row["mime_type"]:
        raise ValueError("Medical file type mismatch")
    record = Record(
        id=row["id"],
        patient=owner,
        title=row["title"],
        file_name=row["file_name"],
        record_date=row["record_date"],
        mime_type=row["mime_type"],
        file_size=row["file_size"],
    )
    record.full_clean()
    record.save(force_insert=True)
    Record.objects.filter(pk=record.pk).update(created_at=row["created_at"])
    key = f"{owner.pk}/{record.pk}"
    s3 = storage()
    s3.put_object(
        Bucket=settings.S3_BUCKET,
        Key=key,
        Body=content,
        ContentType=record.mime_type,
        **settings.S3_OWNER_PARAMETERS,
    )
    with s3.get_object(Bucket=settings.S3_BUCKET, Key=key, **settings.S3_OWNER_PARAMETERS)[
        "Body"
    ] as body:
        if hashlib.sha256(body.read()).hexdigest() != expected:
            raise ValueError("Restored medical file digest mismatch")


def import_home_documents(rows, root):
    from .models import HomeDocument, HomeRequest
    from uuid import UUID

    if not rows:
        return
    if root is None or not settings.S3_BUCKET.startswith("hader-stage-transfer-"):
        raise ValueError("Staging file export required")
    folder = (Path(root) / "home-service-documents").resolve(strict=True)
    for row in rows:
        if row["bucket_id"] != "home-service-documents":
            raise ValueError("Unsupported file manifest bucket")
        parts = row["name"].split("/")
        if (
            len(parts) != 3
            or parts[1] not in ("prescription", "result")
            or parts[-1] in ("", ".", "..")
        ):
            raise ValueError("Invalid home document path")
        visit = HomeRequest.objects.get(legacy_id=UUID(parts[0]), provider__kind="lab")
        path = folder.joinpath(*parts).resolve(strict=True)
        if not path.is_relative_to(folder / parts[0] / parts[1]) or not path.is_file():
            raise ValueError("Invalid home document")
        size, mime = row["metadata"]["size"], row["metadata"]["mimetype"]
        if (
            not 0 < size <= 10 * 1024**2
            or size != path.stat().st_size
            or mime not in ("application/pdf", "image/png", "image/jpeg")
        ):
            raise ValueError("Invalid home document metadata")
        data = path.read_bytes()
        digest = hashlib.sha256(data).hexdigest()
        if row.get("sha256", digest) != digest:
            raise ValueError("Home document digest mismatch")
        if document_mime(data, ("JPEG", "PNG")) != mime:
            raise ValueError("Home document type mismatch")
        obj = HomeDocument.objects.create(
            pk=row["id"], request=visit, kind=parts[1], name=parts[-1], size=size, mime=mime
        )
        key = f"{visit.patient_id}/{obj.pk}"
        storage().put_object(
            Bucket=settings.S3_BUCKET,
            Key=key,
            Body=data,
            ContentType=mime,
            **settings.S3_OWNER_PARAMETERS,
        )
        with storage().get_object(
            Bucket=settings.S3_BUCKET, Key=key, **settings.S3_OWNER_PARAMETERS
        )["Body"] as body:
            if hashlib.sha256(body.read()).hexdigest() != digest:
                raise ValueError("Home document verification failed")
