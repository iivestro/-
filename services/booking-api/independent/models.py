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


class RepresentativeSlot(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    doctor = models.ForeignKey(Account, on_delete=models.PROTECT, related_name="representative_slots")
    day = models.DateField()
    starts = models.TimeField()
    ends = models.TimeField()
    capacity = models.PositiveSmallIntegerField(default=1)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=models.Q(starts__lt=models.F("ends")), name="ind_rep_slot_hours"),
            models.CheckConstraint(condition=models.Q(capacity__gte=1, capacity__lte=30), name="ind_rep_slot_capacity"),
            models.UniqueConstraint(fields=["doctor","day","starts"], name="ind_rep_slot_unique"),
        ]


class RepresentativeVisit(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    slot = models.ForeignKey(RepresentativeSlot, on_delete=models.PROTECT, related_name="visits")
    doctor = models.ForeignKey(Account, on_delete=models.PROTECT, related_name="representative_visits")
    representative = models.ForeignKey(Account, on_delete=models.PROTECT, related_name="my_representative_visits")
    day = models.DateField()
    status = models.CharField(max_length=16, default="pending")
    arrival = models.DateTimeField(null=True)
    notes = models.CharField(max_length=500, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=models.Q(status__in=["pending","approved","rejected","completed"]), name="ind_rep_visit_status"),
            models.UniqueConstraint(fields=["doctor","representative","day"], name="ind_one_rep_visit_daily"),
            models.UniqueConstraint(fields=["doctor","arrival"], condition=models.Q(status__in=["approved","completed"], arrival__isnull=False), name="ind_unique_rep_arrival"),
            models.CheckConstraint(condition=~models.Q(status__in=["approved","completed"]) | models.Q(arrival__isnull=False), name="ind_rep_arrival_required"),
        ]


class HomeProvider(models.Model):
    account = models.OneToOneField(Account, on_delete=models.PROTECT, primary_key=True)
    kind = models.CharField(max_length=16, choices=[("nurse_male","Male nurse"),("nurse_female","Female nurse"),("laboratory","Laboratory")])
    active = models.BooleanField(default=True)
    subscription_expires_at = models.DateTimeField()


class HomeRequest(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    patient = models.ForeignKey(Account, on_delete=models.PROTECT, related_name="my_home_requests")
    provider = models.ForeignKey(HomeProvider, on_delete=models.PROTECT, related_name="requests")
    description = models.CharField(max_length=4000)
    address = models.CharField(max_length=500, blank=True)
    phone = models.CharField(max_length=11)
    latitude = models.FloatField(null=True)
    longitude = models.FloatField(null=True)
    status = models.CharField(max_length=16, default="pending")
    arrival = models.DateTimeField(null=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=models.Q(status__in=["pending","quoted","confirmed","en_route","arrived","completed","cancelled"]), name="ind_home_status"),
            models.CheckConstraint(condition=models.Q(latitude__isnull=True,longitude__isnull=True) | models.Q(latitude__isnull=False,longitude__isnull=False,latitude__gte=-90,latitude__lte=90,longitude__gte=-180,longitude__lte=180), name="ind_home_coordinates"),
            models.CheckConstraint(condition=~models.Q(status__in=["quoted","confirmed","en_route","arrived","completed"]) | models.Q(arrival__isnull=False), name="ind_home_arrival"),
        ]
        indexes = [models.Index(fields=["provider","status","created_at"],name="ind_home_provider_status")]


class EmergencyChat(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    patient = models.ForeignKey(Account,on_delete=models.PROTECT,related_name="emergency_chats")
    doctor = models.ForeignKey(Account,on_delete=models.PROTECT,related_name="assigned_emergencies",null=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["patient"],name="ind_one_open_chat")]


class EmergencyMessage(models.Model):
    chat = models.ForeignKey(EmergencyChat,on_delete=models.CASCADE,related_name="messages")
    sender = models.ForeignKey(Account,on_delete=models.PROTECT)
    text = models.CharField(max_length=2000)
    created_at = models.DateTimeField(auto_now_add=True)


class ApprovalAudit(models.Model):
    actor = models.ForeignKey(Account,on_delete=models.PROTECT,related_name="approval_actions")
    target = models.ForeignKey(Account,on_delete=models.PROTECT,related_name="approval_history")
    before = models.CharField(max_length=16)
    after = models.CharField(max_length=16)
    created_at = models.DateTimeField(auto_now_add=True)
