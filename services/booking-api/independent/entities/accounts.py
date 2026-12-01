from uuid import uuid4
from django.db import models
from django.contrib.auth.models import AbstractUser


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
