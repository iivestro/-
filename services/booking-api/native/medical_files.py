"""Validation for private medical files before they become downloadable."""

from io import BytesIO
import socket
import struct

from django.conf import settings
from PIL import Image
from pypdf import PdfReader
from pypdf.errors import PyPdfError
from pypdf.generic import DictionaryObject
from rest_framework.exceptions import APIException, ValidationError


MAX_SIZE = 10 * 1024**2
IMAGE_FORMATS = ("JPEG", "PNG", "WEBP")


class MedicalScannerUnavailable(APIException):
    status_code = 503
    default_detail = "Medical file scanning is temporarily unavailable."


def scanner_ready():
    host = settings.MEDICAL_CLAMAV_HOST
    if not host:
        return True
    try:
        with socket.create_connection((host, settings.MEDICAL_CLAMAV_PORT), timeout=2) as daemon:
            daemon.sendall(b"zPING\x00")
            with daemon.makefile("rb") as reply:
                return reply.read(5) == b"PONG\x00"
    except OSError:
        return False


def scan(content):
    if not settings.MEDICAL_CLAMAV_HOST:
        return
    try:
        with socket.create_connection(
            (settings.MEDICAL_CLAMAV_HOST, settings.MEDICAL_CLAMAV_PORT), timeout=5
        ) as daemon:
            daemon.sendall(b"zINSTREAM\x00")
            daemon.sendall(struct.pack("!I", len(content)) + content + struct.pack("!I", 0))
            received = bytearray()
            while b"\x00" not in received and len(received) < 1024:
                chunk = daemon.recv(1024 - len(received))
                if not chunk:
                    break
                received.extend(chunk)
            reply = bytes(received).partition(b"\x00")[0] if b"\x00" in received else b""
    except OSError as exc:
        raise MedicalScannerUnavailable() from exc
    if reply.endswith(b" FOUND"):
        raise ValidationError("Medical file rejected by the scanner.")
    if reply != b"stream: OK":
        raise MedicalScannerUnavailable()


def document_mime(content, image_formats=IMAGE_FORMATS):
    if not 0 < len(content) <= MAX_SIZE:
        raise ValidationError("Select a medical file of at most 10 MiB.")
    scan(content)
    try:
        if content.startswith(b"%PDF-"):
            with PdfReader(BytesIO(content), strict=True) as pdf:
                if pdf.is_encrypted or not pdf.pages:
                    raise ValueError
                form = pdf.root_object.get("/AcroForm")
                opening = pdf.root_object.get("/OpenAction")
                if (form and "/XFA" in form.get_object()) or isinstance(
                    opening and opening.get_object(), DictionaryObject
                ):
                    raise ValueError
                names = pdf.root_object.get("/Names")
                if names and any(
                    key in names.get_object() for key in ("/JavaScript", "/EmbeddedFiles")
                ):
                    raise ValueError
            return "application/pdf"
        with Image.open(BytesIO(content), formats=list(image_formats)) as image:
            if image.width * image.height > 24000000 or getattr(image, "n_frames", 1) != 1:
                raise ValueError
            mime = Image.MIME[image.format]
            image.verify()
        with Image.open(BytesIO(content), formats=list(image_formats)) as image:
            image.load()
        return mime
    except (
        PyPdfError,
        ValueError,
        TypeError,
        AttributeError,
        KeyError,
        OSError,
        SyntaxError,
        Image.DecompressionBombError,
        RecursionError,
    ) as exc:
        raise ValidationError("Select a valid PDF or supported image.") from exc


def validate_upload(upload, image_formats=IMAGE_FORMATS):
    if not 0 < upload.size <= MAX_SIZE:
        raise ValidationError("Select a medical file of at most 10 MiB.")
    content = upload.read(MAX_SIZE + 1)
    try:
        return document_mime(content, image_formats)
    finally:
        upload.seek(0)
