from uuid import uuid4
from django.contrib.auth.models import AbstractUser
from django.db import models


class Account(AbstractUser):
    class Role(models.TextChoices):
        PATIENT = "patient", "Patient"
        DOCTOR = "doctor", "Doctor"
        CENTER = "medical_center", "Medical center"
        EMERGENCY = "emergency_doctor", "Emergency doctor"
        REPRESENTATIVE = "representative", "Representative"
        PROVIDER = "home_service_provider", "Home service provider"
        ADMIN = "admin", "Administrator"

    class Approval(models.TextChoices):
        PENDING = "pending", "Pending"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"
        SUSPENDED = "suspended", "Suspended"

    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    role = models.CharField(max_length=32, choices=Role.choices, default=Role.PATIENT)
    approval_status = models.CharField(max_length=16, choices=Approval.choices, default=Approval.PENDING)

    @property
    def approved(self):
        return self.is_active and self.approval_status == self.Approval.APPROVED


class Report(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    patient = models.ForeignKey(Account, on_delete=models.PROTECT, related_name="private_reports")
    title = models.CharField(max_length=180)
    mime_type = models.CharField(max_length=32)
    size = models.PositiveIntegerField()
    sha256 = models.CharField(max_length=64)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=["patient", "-created_at", "id"], name="ind_report_owner_date")]
        constraints = [
            models.CheckConstraint(condition=models.Q(size__gt=0, size__lte=10485760), name="ind_report_size"),
            models.CheckConstraint(condition=models.Q(mime_type__in=["application/pdf", "image/jpeg", "image/png", "image/webp"]), name="ind_report_mime"),
        ]
