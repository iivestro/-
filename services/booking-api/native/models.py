import uuid
from django.contrib.auth.models import AbstractUser
from django.db import models


class Account(AbstractUser):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    role = models.CharField(max_length=32, default="patient", choices=[(r, r) for r in
        ("patient", "doctor", "center_doctor", "medical_center", "representative",
         "home_service_provider", "staff", "emergency_doctor", "admin")])
    full_name = models.CharField(max_length=150, blank=True)
    governorate = models.CharField(max_length=80, blank=True)
    age = models.PositiveSmallIntegerField(null=True)


class History(models.Model):
    patient = models.OneToOneField(Account, primary_key=True, on_delete=models.CASCADE)
    chronic_conditions = models.TextField(blank=True)
    current_complaints = models.TextField(blank=True)
    updated_at = models.DateTimeField(auto_now=True)


class Record(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    patient = models.ForeignKey(Account, on_delete=models.CASCADE)
    title = models.CharField(max_length=160)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=["patient", "-created_at", "-id"])]


class Clinic(models.Model):
    doctor = models.OneToOneField(Account, primary_key=True, on_delete=models.PROTECT)
    center = models.ForeignKey(Account, null=True, on_delete=models.PROTECT, related_name="clinics")
    daily_limit = models.PositiveIntegerField()


class Appointment(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    clinic = models.ForeignKey(Clinic, on_delete=models.PROTECT)
    patient = models.ForeignKey(Account, on_delete=models.PROTECT)
    requested_date = models.DateField()
    appointment_at = models.DateTimeField(null=True)
    status = models.CharField(max_length=16, default="pending")
    notes = models.TextField(null=True)
    rejection_reason = models.TextField(null=True)

    class Meta:
        indexes = [models.Index(fields=["clinic", "requested_date", "status"]),
                   models.Index(fields=["patient", "-requested_date"])]
        constraints = [models.UniqueConstraint(fields=["patient", "clinic", "requested_date"],
            condition=models.Q(status__in=["pending", "confirmed"]), name="native_one_active_booking")]
