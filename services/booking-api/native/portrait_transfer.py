"""Import portraits from a local, checksummed Supabase storage export."""

import hashlib
from pathlib import Path
from urllib.parse import unquote, urlsplit

from django.core.files.uploadedfile import SimpleUploadedFile
from django.urls import reverse

from .chat_images import Upload
from .models import DoctorPortrait


BUCKET = "doctor-photos"
PUBLIC_PATH = f"/storage/v1/object/public/{BUCKET}/"
MAX_SIZE = 5 * 1024**2


class PortraitExport:
    def __init__(self, rows, directory, *, required):
        self.required = required or bool(rows)
        self.rows = {row["name"]: row for row in rows}
        self.used = set()
        if len(self.rows) != len(rows):
            raise ValueError("Duplicate portrait object path")
        if self.rows and directory is None:
            raise ValueError("Portrait export directory is missing")
        self.root = (Path(directory).resolve(strict=True) / BUCKET) if self.rows else None
        if self.root and (self.root.is_symlink() or not self.root.is_dir()):
            raise ValueError("Invalid portrait bucket directory")

    def attach(self, clinic):
        if not clinic.photo_url or not self.required:
            return
        url = urlsplit(clinic.photo_url)
        name = unquote(url.path.removeprefix(PUBLIC_PATH))
        if (
            url.scheme != "https"
            or not url.hostname
            or not url.path.startswith(PUBLIC_PATH)
            or any(part in ("", ".", "..") for part in name.split("/"))
        ):
            raise ValueError("Doctor profile has an unmapped portrait URL")
        row = self.rows.get(name)
        if row is None or row.get("bucket_id") != BUCKET:
            raise ValueError("Doctor portrait missing from the export manifest")
        path = self.root.joinpath(*name.split("/")).resolve(strict=True)
        if not path.is_relative_to(self.root) or not path.is_file():
            raise ValueError("Invalid portrait object path")
        with path.open("rb") as source:
            data = source.read(MAX_SIZE + 1)
        if not 0 < len(data) <= MAX_SIZE or len(data) != row["metadata"]["size"]:
            raise ValueError("Portrait size mismatch")
        digest = hashlib.sha256(data).hexdigest()
        if digest != row.get("sha256"):
            raise ValueError("Portrait digest mismatch")
        form = Upload(data={"image": SimpleUploadedFile(path.name, data)})
        if not form.is_valid():
            raise ValueError("Invalid portrait image")
        mime, content = form.validated_data["image"]
        if mime != row["metadata"]["mimetype"]:
            raise ValueError("Portrait MIME type mismatch")
        DoctorPortrait.objects.create(clinic=clinic, mime=mime, content=content)
        clinic.photo_url = reverse("doctor-portrait", args=[clinic.pk]) + f"?v={digest[:24]}"
        clinic.save(update_fields=["photo_url"])
        self.used.add(name)

    def verify_coverage(self):
        if self.rows.keys() - self.used:
            raise ValueError("Portrait export contains unlinked objects")
