"""Local private filesystem adapter for synthetic tests, never a public media URL."""
import hashlib
import os
from pathlib import Path
from uuid import UUID
from django.conf import settings

MAX_BYTES = 10 * 1024 * 1024


def key_for(patient_id, report_id):
    return str(UUID(str(patient_id))) + "/" + str(UUID(str(report_id)))


def root():
    raw = settings.HADER_PRIVATE_ROOT
    if not raw:
        raise RuntimeError("Private storage is not configured")
    path = Path(raw)
    if not path.is_absolute() or not path.is_dir() or path.is_symlink():
        raise RuntimeError("Private storage root must be a real absolute directory")
    return path.resolve(strict=True)


def object_path(patient_id, report_id):
    base = root()
    key = key_for(patient_id, report_id)
    path = base / key
    if path.parent.is_symlink() or path.is_symlink() or not path.resolve().is_relative_to(base):
        raise ValueError("unsafe private object path")
    return path


def write_synthetic(patient_id, report_id, data):
    """Test/restore fixture only, not a public upload API."""
    if not isinstance(data, bytes) or not 0 < len(data) <= MAX_BYTES:
        raise ValueError("invalid object size")
    path = object_path(patient_id, report_id)
    path.parent.mkdir(mode=0o700, exist_ok=True)
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "wb") as output:
        output.write(data)
    return len(data), hashlib.sha256(data).hexdigest()


def open_verified(report):
    """Refuse missing, replaced, oversized or corrupted objects; no path from clients."""
    path = object_path(report.patient_id, report.id)
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    stream = os.fdopen(fd, "rb")
    try:
        if os.fstat(stream.fileno()).st_size != report.size or not 0 < report.size <= MAX_BYTES:
            raise ValueError("size mismatch")
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
        if digest != report.sha256:
            raise ValueError("digest mismatch")
        stream.seek(0)
        return stream
    except BaseException:
        stream.close()
        raise
