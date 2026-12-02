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
    title = models.CharField(max_length=180)
    record_date = models.DateField(null=True)
    file_name = models.CharField(max_length=255, blank=True)
    mime_type = models.CharField(max_length=80, blank=True)
    file_size = models.PositiveIntegerField(null=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=["patient", "-created_at", "-id"])]


class Clinic(models.Model):
    legacy_id = models.UUIDField(null=True, unique=True)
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


class RepSlot(models.Model):
    is_open = models.BooleanField(default=True)
    legacy_id = models.UUIDField(null=True, unique=True)
    doctor = models.ForeignKey(Account, on_delete=models.PROTECT)
    day = models.DateField()
    starts = models.TimeField()
    ends = models.TimeField()
    capacity = models.PositiveSmallIntegerField()

    class Meta:
        indexes = [models.Index(fields=["doctor", "day"])]


class RepVisit(models.Model):
    legacy_id = models.UUIDField(null=True, unique=True)
    representative = models.ForeignKey(Account, on_delete=models.PROTECT)
    doctor = models.ForeignKey(Account, on_delete=models.PROTECT, related_name="visits")
    slot = models.ForeignKey(RepSlot, on_delete=models.PROTECT)
    day = models.DateField()
    status = models.CharField(max_length=16, default="pending")
    notes = models.TextField(blank=True)
    entry_time = models.TimeField(null=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["representative", "doctor", "day"],
                                               name="native_one_daily_rep_visit")]


class HomeProvider(models.Model):
    legacy_id = models.UUIDField(null=True, unique=True)
    account = models.OneToOneField(Account, primary_key=True, on_delete=models.PROTECT)
    kind = models.CharField(max_length=16, choices=[(v, v) for v in ("lab", "nurse_male", "nurse_female")])


class HomeRequest(models.Model):
    legacy_id = models.UUIDField(null=True, unique=True)
    patient = models.ForeignKey(Account, on_delete=models.PROTECT)
    provider = models.ForeignKey(HomeProvider, on_delete=models.PROTECT)
    quoted_price = models.PositiveIntegerField(null=True)
    contact_phone = models.CharField(max_length=32, blank=True)
    address = models.TextField(blank=True)
    description = models.TextField()
    latitude = models.DecimalField(max_digits=9, decimal_places=6, null=True)
    longitude = models.DecimalField(max_digits=9, decimal_places=6, null=True)
    status = models.CharField(max_length=16, default="pending")
    arrival = models.DateTimeField(null=True)
    result = models.TextField(blank=True)


class EmergencyChat(models.Model):
    patient = models.ForeignKey(Account, null=True, on_delete=models.CASCADE)
    visitor_name = models.CharField(max_length=150, blank=True)
    visitor_digest = models.CharField(max_length=64, blank=True)
    doctor = models.ForeignKey(Account, on_delete=models.PROTECT, null=True, related_name="emergency_chats")
    created_at = models.DateTimeField(auto_now_add=True)


class ChatMessage(models.Model):
    chat = models.ForeignKey(EmergencyChat, on_delete=models.CASCADE)
    author = models.ForeignKey(Account, null=True, on_delete=models.PROTECT)
    body = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)


class Offer(models.Model):
    legacy_id = models.UUIDField(null=True, unique=True)
    audience = models.CharField(max_length=16, choices=[("doctor", "doctor"), ("center", "center")])
    body = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)


class Ticket(models.Model):
    owner = models.ForeignKey(Account, on_delete=models.PROTECT)
    subject = models.CharField(max_length=120)
    body = models.TextField()
    reply = models.TextField(blank=True)


class Membership(models.Model):
    account = models.OneToOneField(Account, primary_key=True, on_delete=models.CASCADE)
    starts = models.DateField()
    ends = models.DateField()

    class Meta:
        constraints = [models.CheckConstraint(condition=models.Q(ends__gte=models.F("starts")),
                                              name="native_membership_dates")]


class Notice(models.Model):
    title = models.CharField(max_length=255, blank=True)
    recipient = models.ForeignKey(Account, null=True, on_delete=models.CASCADE)
    audience = models.CharField(max_length=16, default="")
    body = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=["recipient", "-id"]), models.Index(fields=["audience", "-id"])]


class QueueEntry(models.Model):
    appointment = models.OneToOneField(Appointment, on_delete=models.PROTECT)
    clinic = models.ForeignKey(Clinic, on_delete=models.PROTECT)
    day = models.DateField()
    number = models.PositiveIntegerField()
    status = models.CharField(max_length=16, default="waiting")

    class Meta:
        constraints = [models.UniqueConstraint(fields=["clinic", "day", "number"], name="native_queue_number")]
        indexes = [models.Index(fields=["clinic", "day", "status", "number"])]


class Shift(models.Model):
    clinic = models.ForeignKey(Clinic, on_delete=models.CASCADE)
    weekday = models.PositiveSmallIntegerField()
    starts = models.TimeField()
    ends = models.TimeField()

    class Meta:
        indexes = [models.Index(fields=["clinic", "weekday", "starts"])]
        constraints = [models.CheckConstraint(condition=models.Q(ends__gt=models.F("starts")),
                                              name="native_valid_shift")]


class ChatImage(models.Model):
    message = models.OneToOneField(ChatMessage, primary_key=True, on_delete=models.CASCADE, related_name="image")
    mime = models.CharField(max_length=32)
    content = models.BinaryField()


class Device(models.Model):
    account = models.ForeignKey(Account, on_delete=models.CASCADE)
    identity = models.CharField(max_length=64, unique=True)
    subscription = models.JSONField()
    session = models.ForeignKey("sessions.Session", on_delete=models.CASCADE)
    registered = models.DateTimeField(auto_now_add=True)


class Delivery(models.Model):
    device = models.ForeignKey(Device, on_delete=models.CASCADE)
    notice = models.ForeignKey(Notice, on_delete=models.CASCADE)
    attempts = models.PositiveSmallIntegerField(default=0)
    next_try = models.DateTimeField()
    ticket = models.CharField(max_length=128, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["device", "notice"], name="device_notice_once")]
        indexes = [models.Index(fields=["next_try", "id"])]


class NoticeRead(models.Model):
    notice = models.ForeignKey(Notice, on_delete=models.CASCADE)
    account = models.ForeignKey(Account, on_delete=models.CASCADE)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["notice", "account"], name="native_one_read_receipt")]


class ProviderLocation(models.Model):
    account = models.OneToOneField(Account, primary_key=True, on_delete=models.CASCADE)
    latitude = models.FloatField(db_index=True)
    longitude = models.FloatField()


class Contact(models.Model):
    account = models.OneToOneField(Account, primary_key=True, on_delete=models.CASCADE)
    phone = models.CharField(max_length=32)


class RepresentativeProfile(models.Model):
    account = models.OneToOneField(Account, primary_key=True, on_delete=models.CASCADE)
    employer_type = models.CharField(max_length=24)
    employer_name = models.CharField(max_length=180)
    status = models.CharField(max_length=16)


class HomeDocument(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    request = models.ForeignKey(HomeRequest, on_delete=models.PROTECT)
    kind = models.CharField(max_length=16)
    name = models.CharField(max_length=255)
    mime = models.CharField(max_length=80)
    size = models.PositiveIntegerField()
