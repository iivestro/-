from uuid import uuid4
from django.db import models
from .accounts import Account


class BookingTarget(models.Model):
    """One clinic doctor or center doctor, with explicit managing account."""
    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    doctor = models.ForeignKey(Account, on_delete=models.PROTECT, related_name="booking_targets")
    center = models.ForeignKey(Account, on_delete=models.PROTECT, null=True, blank=True, related_name="center_targets")
    active = models.BooleanField(default=True)
    subscription_expires_at = models.DateTimeField()


class BookingDay(models.Model):
    target = models.ForeignKey(BookingTarget, on_delete=models.PROTECT, related_name="booking_days")
    day = models.DateField()
    opens_at = models.TimeField()
    closes_at = models.TimeField()
    capacity = models.PositiveIntegerField(null=True, blank=True)  # null = unlimited
    active = models.BooleanField(default=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["target", "day"], name="ind_unique_booking_day"),
            models.CheckConstraint(condition=models.Q(opens_at__lt=models.F("closes_at")), name="ind_booking_hours"),
            models.CheckConstraint(condition=models.Q(capacity__isnull=True) | models.Q(capacity__gte=1), name="ind_booking_capacity"),
        ]


class Appointment(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        CONFIRMED = "confirmed", "Confirmed"
        REJECTED = "rejected", "Rejected"
        CANCELLED = "cancelled", "Cancelled"
        COMPLETED = "completed", "Completed"

    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    patient = models.ForeignKey(Account, on_delete=models.PROTECT, related_name="appointments")
    target = models.ForeignKey(BookingTarget, on_delete=models.PROTECT, related_name="appointments")
    day = models.DateField()
    arrival_at = models.DateTimeField(null=True, blank=True)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.PENDING)
    notes = models.CharField(max_length=1000, blank=True)
    rejection_reason = models.CharField(max_length=1000, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=models.Q(status__in=["pending", "confirmed", "rejected", "cancelled", "completed"]), name="ind_appointment_status"),
            models.CheckConstraint(condition=~models.Q(status="pending") | models.Q(arrival_at__isnull=True), name="ind_pending_date_only"),
            models.CheckConstraint(condition=~models.Q(status__in=["confirmed", "completed"]) | models.Q(arrival_at__isnull=False), name="ind_arrival_required"),
            models.UniqueConstraint(fields=["patient", "target", "day"], condition=models.Q(status__in=["pending", "confirmed"]), name="ind_one_active_booking"),
            models.UniqueConstraint(fields=["target", "arrival_at"], condition=models.Q(status__in=["pending", "confirmed"]) & models.Q(arrival_at__isnull=False), name="ind_one_active_arrival"),
        ]
        indexes = [
            models.Index(fields=["target", "day", "status"], name="ind_booking_capacity_lookup"),
            models.Index(fields=["patient", "-created_at", "id"], name="ind_patient_booking_history"),
        ]
