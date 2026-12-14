"""Store a synthetic, clinician-scoped PDF in disposable staging."""
from datetime import timedelta

from django.conf import settings
from django.utils import timezone

from native.models import Account, Appointment, Clinic, Record
from native.test_documents_fixture import sample_pdf
from native.views import storage


assert settings.HADER_STAGE_PORTALS
assert settings.DATABASES["default"]["NAME"] == "hader_stage"
assert settings.S3_BUCKET == "hader-stage-medical"
patient = Account.objects.get(username="+9647700000002", role="patient")
clinic = Clinic.objects.get(doctor__username="booking-browser@staging.invalid")
# Give the synthetic clinician a confirmed appointment inside the authorized
# access window, with a concrete timestamp, as a real booking would have.
arrival = timezone.now() + timedelta(minutes=30)
Appointment.objects.create(clinic=clinic, patient=patient, status="confirmed",
                           requested_date=timezone.localdate(arrival), appointment_at=arrival)
document = sample_pdf()
row = Record.objects.create(patient=patient, title="Synthetic mobile PDF", file_name="fixture.pdf",
                            mime_type="application/pdf", file_size=len(document))
storage().put_object(Bucket=settings.S3_BUCKET, Key=f"{patient.pk}/{row.pk}", Body=document)
