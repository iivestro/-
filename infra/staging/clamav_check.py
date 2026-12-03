"""Exercise the real ClamAV daemon and private upload path on disposable staging."""
import socket
from time import monotonic, sleep

from django.conf import settings
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client
from native.medical_files import MAX_SIZE
from native.models import Account, Record
from native.test_documents_fixture import sample_pdf
from native.views import storage
import os


assert settings.DATABASES["default"]["NAME"] == "hader_stage"
assert settings.S3_BUCKET == "hader-stage-medical"
assert settings.MEDICAL_CLAMAV_HOST == "scanner"

# EICAR's standard harmless antivirus test signature. It is never put into storage.
EICAR = b"X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"


def check_ready():
    deadline = monotonic() + 120
    while monotonic() < deadline:
        try:
            with socket.create_connection((settings.MEDICAL_CLAMAV_HOST, settings.MEDICAL_CLAMAV_PORT), timeout=2) as conn:
                conn.sendall(b"zPING\x00")
                if conn.recv(32).startswith(b"PONG"):
                    return
        except OSError:
            pass
        sleep(2)
    raise RuntimeError("The staging scanner never became ready")


def check_uploads():
    account, _ = Account.objects.get_or_create(username="synthetic-scanner-fixture")
    client = Client(HTTP_HOST="localhost")
    client.force_login(account)

    def upload(payload):
        assert len(payload) < MAX_SIZE
        return client.post("/v2/medical/records", {"title": "Synthetic ClamAV check",
            "file": SimpleUploadedFile("synthetic.pdf", payload, "application/pdf")})

    if os.getenv("EXPECT_CLAMAV_OFFLINE") == "1":
        response = upload(sample_pdf())
        assert response.status_code == 503, response.status_code
        assert not Record.objects.filter(patient=account).exists()
        print("PASS ClamAV outage: uploads fail closed")
        return

    check_ready()
    response = upload(EICAR)
    assert response.status_code == 400, response.status_code
    assert response.json()["detail"] == "Medical file rejected by the scanner."
    assert not Record.objects.filter(patient=account).exists()
    response = upload(sample_pdf())
    assert response.status_code == 201, response.status_code
    report = Record.objects.get(pk=response.json()["id"], patient=account)
    key = f"{account.pk}/{report.pk}"
    with storage().get_object(Bucket=settings.S3_BUCKET, Key=key)["Body"] as body:
        assert body.read() == sample_pdf()
    storage().delete_object(Bucket=settings.S3_BUCKET, Key=key)
    report.delete()
    print("PASS live ClamAV: clean PDF accepted, EICAR rejected")


check_uploads()
