import uuid
from django.contrib.auth.models import AbstractUser
from django.db import models, transaction
from django.utils.crypto import salted_hmac
from django.utils import timezone


class Account(AbstractUser):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    role = models.CharField(max_length=32, default="patient", choices=[(r, r) for r in
        ("patient", "doctor", "center_doctor", "medical_center", "representative",
         "home_service_provider", "staff", "admin")])
    full_name = models.CharField(max_length=150, blank=True)
    governorate = models.CharField(max_length=80, blank=True)
    age = models.PositiveSmallIntegerField(null=True)
    session_revision = models.UUIDField(null=True, editable=False)

    @transaction.atomic
    def set_portal_access(self, approved):
        if self.is_active != approved:
            self.is_active = approved
            self.session_revision = uuid.uuid4()
            self.save(update_fields=["is_active", "session_revision"])
            if not approved:
                Device.objects.filter(account=self).delete()

    def _get_session_auth_hash(self, secret=None):
        original = super()._get_session_auth_hash(secret)
        if self.session_revision is None:
            return original
        return salted_hmac(
            "hader.Account.session_revision",
            f"{original}:{self.session_revision}",
            secret=secret,
            algorithm="sha256",
        ).hexdigest()


    class Meta(AbstractUser.Meta):
        indexes = [models.Index(models.functions.Upper("full_name"), name="native_patient_name_ci",
                                condition=models.Q(role="patient"))]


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
    specialty = models.ForeignKey("Specialty", null=True, on_delete=models.PROTECT)
    practice = models.ForeignKey("Practice", null=True, on_delete=models.PROTECT)
    specialty_name = models.CharField(max_length=180, blank=True)
    qualification = models.TextField(blank=True)
    bio = models.TextField(blank=True)
    photo_url = models.TextField(blank=True)
    experience_years = models.PositiveIntegerField(null=True)
    consultation_fee = models.DecimalField(null=True, max_digits=14, decimal_places=2)
    legacy_id = models.UUIDField(null=True, unique=True)
    doctor = models.OneToOneField(Account, primary_key=True, on_delete=models.PROTECT)
    center = models.ForeignKey(Account, null=True, on_delete=models.PROTECT, related_name="clinics")
    daily_limit = models.PositiveIntegerField()


class Appointment(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    clinic = models.ForeignKey(Clinic, on_delete=models.PROTECT)
    patient = models.ForeignKey(Account, on_delete=models.PROTECT)
    created_at = models.DateTimeField(null=True, default=timezone.now, db_index=True)
    requested_date = models.DateField()
    appointment_at = models.DateTimeField(null=True)
    status = models.CharField(max_length=16, default="pending")
    notes = models.TextField(null=True)
    rejection_reason = models.TextField(null=True)
    cancellation_reason = models.TextField(blank=True, default='')

    class Meta:
        indexes = [models.Index(fields=["clinic", "requested_date", "status"]),
                   models.Index(fields=["patient", "-requested_date"]),
                   models.Index(models.F("created_at").desc(nulls_last=True), models.F("id").desc(),
                                name="native_admin_booking_order_idx"),
                   models.Index(fields=["clinic", "appointment_at"],
                                condition=models.Q(status="confirmed"),
                                name="native_booking_time_queue_idx"),
                   models.Index(fields=["appointment_at", "id"], condition=models.Q(status="confirmed"),
                                name="native_confirmed_due_idx"),
                   models.Index(fields=["patient", "-id"], name="native_patient_booking_idx")]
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


ACTIVE_HOME_QUEUE_STATES = ("confirmed", "en_route", "arrived")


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
    cancellation_reason = models.TextField(blank=True, default='')

    class Meta:
        indexes = [
            models.Index(
                fields=["provider", "arrival", "id"],
                condition=models.Q(status__in=ACTIVE_HOME_QUEUE_STATES),
                name="native_home_active_arrival_idx",
            ),
        ]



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
    legacy_id = models.UUIDField(null=True, unique=True)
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
    is_available = models.BooleanField(default=True)
    daily_limit = models.PositiveIntegerField(null=True)
    legacy_id = models.UUIDField(null=True, unique=True)
    clinic = models.ForeignKey(Clinic, on_delete=models.CASCADE)
    weekday = models.PositiveSmallIntegerField()
    starts = models.TimeField()
    ends = models.TimeField()

    class Meta:
        indexes = [models.Index(fields=["clinic", "weekday", "starts"])]
        constraints = [models.CheckConstraint(condition=models.Q(ends__gt=models.F("starts")),
                                              name="native_valid_shift")]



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


class BroadcastFanout(models.Model):
    notice = models.OneToOneField(Notice, primary_key=True, on_delete=models.CASCADE)
    last_device_id = models.PositiveBigIntegerField(default=0)


class RequestReplay(models.Model):
    account = models.ForeignKey(Account, on_delete=models.CASCADE)
    operation = models.CharField(max_length=16)
    key_digest = models.CharField(max_length=64)
    request_digest = models.CharField(max_length=64)
    encrypted_response = models.BinaryField()
    expires_at = models.DateTimeField(db_index=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["account", "operation", "key_digest"],
                                               name="native_request_replay_once")]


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


class Specialty(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4)
    name_ar = models.CharField(max_length=180)
    name_en = models.CharField(max_length=180, blank=True)
    is_active = models.BooleanField(default=True)


class Practice(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4)
    name = models.CharField(max_length=180)
    address = models.TextField(blank=True)
    phone = models.CharField(max_length=32, blank=True)
    city = models.CharField(max_length=120, blank=True)
    maps_url = models.TextField(blank=True)
    latitude = models.FloatField(null=True)
    longitude = models.FloatField(null=True)
    is_active = models.BooleanField(default=True)


class CenterAffiliation(models.Model):
    legacy_id = models.UUIDField(null=True, unique=True)
    center = models.ForeignKey(Account, on_delete=models.CASCADE)
    doctor = models.ForeignKey(Clinic, on_delete=models.CASCADE)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["center","doctor"], name="native_center_affiliation")]


class Consent(models.Model):
    legacy_id = models.UUIDField(null=True, unique=True)
    account = models.ForeignKey(Account, on_delete=models.CASCADE)
    document = models.TextField()
    version = models.TextField()
    accepted_at = models.DateTimeField()


class ServicePrice(models.Model):
    service = models.CharField(max_length=64, primary_key=True)
    monthly_fee = models.DecimalField(max_digits=14, decimal_places=2)
    duration_days = models.PositiveIntegerField()


class RepPayment(models.Model):
    legacy_id = models.UUIDField(null=True, unique=True)
    representative = models.ForeignKey(Account, on_delete=models.PROTECT, related_name="+")
    recorded_by = models.ForeignKey(Account, on_delete=models.PROTECT, null=True, related_name="+")
    amount = models.DecimalField(max_digits=14, decimal_places=2)
    period_days = models.PositiveIntegerField()
    paid_at = models.DateTimeField()
    expires_at = models.DateTimeField()

class CenterProfile(models.Model):
    account = models.OneToOneField(Account, primary_key=True, on_delete=models.CASCADE)
    legacy_id = models.UUIDField(null=True, unique=True)
    name = models.CharField(max_length=180)
    address = models.TextField(blank=True)
    city = models.CharField(max_length=120, blank=True)
    maps_url = models.TextField(blank=True)
    image_url = models.TextField(blank=True)


class CenterPortrait(models.Model):
    center = models.OneToOneField(CenterProfile, primary_key=True, on_delete=models.CASCADE)
    content = models.BinaryField()
    mime = models.CharField(max_length=40)


class DoctorPortrait(models.Model):
    clinic = models.OneToOneField(Clinic, primary_key=True, on_delete=models.CASCADE)
    content = models.BinaryField()
    mime = models.CharField(max_length=40)


class AdminAuthenticator(models.Model):
    account = models.OneToOneField(Account, primary_key=True, on_delete=models.CASCADE)
    encrypted_key = models.BinaryField()
    revision = models.UUIDField(default=uuid.uuid4)
    last_step = models.BigIntegerField(default=-1)
    failed_attempts = models.PositiveSmallIntegerField(default=0)
    retry_after = models.DateTimeField(null=True)


class RegistrationPolicySnapshot(models.Model):
    version = models.CharField(max_length=64, primary_key=True)
    documents = models.JSONField()
    captured_at = models.DateTimeField(auto_now_add=True)


class RegistrationConsent(models.Model):
    account = models.OneToOneField(Account, primary_key=True, on_delete=models.CASCADE)
    document_version = models.CharField(max_length=64)
    accepted_at = models.DateTimeField(auto_now_add=True)


class VerifiedErasure(models.Model):
    account = models.OneToOneField(Account, primary_key=True, on_delete=models.CASCADE)
    ticket = models.OneToOneField(Ticket, on_delete=models.PROTECT)
    verified_at = models.DateTimeField(auto_now_add=True)


class ErasureReceipt(models.Model):
    ticket_number = models.PositiveBigIntegerField(primary_key=True)
    decision_digest = models.CharField(max_length=64)
    pending_keys = models.JSONField(default=list)
    completed_at = models.DateTimeField(null=True)


class CredentialReview(models.Model):
    provider = models.ForeignKey(Account, on_delete=models.CASCADE, related_name="credentials")
    reviewer = models.ForeignKey(Account, on_delete=models.PROTECT, related_name="+")
    authority = models.CharField(max_length=100)
    reference = models.CharField(max_length=90)
    expires = models.DateField()
    verified = models.BooleanField()
    checked_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-pk"]


class PrivacyFollowup(models.Model):
    ticket_number = models.PositiveBigIntegerField(primary_key=True)
    lookup = models.CharField(max_length=64, unique=True)
    queued_at = models.DateTimeField(null=True)
    operator = models.ForeignKey(Account, null=True, on_delete=models.SET_NULL)
    notified_at = models.DateTimeField(null=True)


class Incident(models.Model):
    category = models.CharField(max_length=20, choices=[
        ("privacy", "خصوصية"), ("outage", "توقف خدمة"), ("access", "وصول غير مصرّح"),
    ])
    reference = models.SlugField(max_length=48, unique=True)
    opened_by = models.ForeignKey(Account, on_delete=models.PROTECT, related_name="+")
    opened_at = models.DateTimeField(auto_now_add=True)
    closed_by = models.ForeignKey(Account, on_delete=models.PROTECT, related_name="+", null=True)
    closed_at = models.DateTimeField(null=True)


class GovernanceCase(models.Model):
    class Kind(models.TextChoices):
        COMPLAINT = "complaint", "شكوى"
        ACCESS = "access", "طلب وصول إلى البيانات"
        CORRECTION = "correction", "طلب تصحيح البيانات"
        DELETION = "deletion", "مراجعة طلب المحو"
        DISCLOSURE = "disclosure", "طلب إفصاح قانوني"
        INCIDENT = "incident", "متابعة حادث أمني"

    class State(models.TextChoices):
        OPEN = "open", "مفتوح"
        REVIEW = "review", "قيد المراجعة"
        CLOSED = "closed", "مغلق"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    kind = models.CharField(max_length=16, choices=Kind.choices)
    state = models.CharField(max_length=8, choices=State.choices, default=State.OPEN)
    opened_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        permissions = [("review_governancecase", "Can review and close legal cases")]


class GovernanceEvent(models.Model):
    case = models.ForeignKey(GovernanceCase, on_delete=models.PROTECT)
    actor = models.UUIDField()
    state = models.CharField(max_length=8, choices=GovernanceCase.State.choices)
    occurred_at = models.DateTimeField(auto_now_add=True)


class DoctorChatPolicy(models.Model):
    class Audience(models.TextChoices):
        PATIENT = "patient", "المراجع"
        DOCTOR = "doctor", "الطبيب"

    audience = models.CharField(max_length=7, choices=Audience)
    version = models.PositiveIntegerField()
    body = models.TextField()
    digest = models.CharField(max_length=64)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["audience", "version"], name="chat_policy_version_unique")]


class DoctorChatControl(models.Model):
    enabled = models.BooleanField(default=False)
    patient_policy = models.ForeignKey(DoctorChatPolicy, on_delete=models.PROTECT, related_name="+")
    doctor_policy = models.ForeignKey(DoctorChatPolicy, on_delete=models.PROTECT, related_name="+")
    retention_days = models.PositiveIntegerField(null=True, blank=True)
    retention_reference = models.CharField(max_length=80, blank=True)

    class Meta:
        constraints = [models.CheckConstraint(condition=models.Q(pk=1), name="chat_control_singleton")]
        permissions = [("manage_doctor_chat", "Can manage doctor chat settings and review consent records")]


class DoctorChatProvider(models.Model):
    account = models.OneToOneField(Account, on_delete=models.CASCADE, primary_key=True)
    approved = models.BooleanField(default=False)
    available_until = models.DateTimeField(null=True, blank=True)


class DoctorThread(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    # Preserve evidence independently of the lifecycle of the login accounts.
    patient = models.UUIDField()
    doctor = models.UUIDField()
    patient_revision = models.UUIDField(null=True)
    doctor_revision = models.UUIDField(null=True)
    requested_at = models.DateTimeField(default=timezone.now)
    started_at = models.DateTimeField(null=True)
    ended_at = models.DateTimeField(null=True)
    purged_at = models.DateTimeField(null=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["patient"], condition=models.Q(ended_at__isnull=True),
                                    name="chat_open_per_patient"),
            models.UniqueConstraint(fields=["doctor"], condition=models.Q(ended_at__isnull=True),
                                    name="chat_open_per_doctor"),
        ]
        indexes = [models.Index(fields=["ended_at"], condition=models.Q(purged_at__isnull=True),
                                name="chat_retention_lookup")]


class DoctorChatConsent(models.Model):
    account = models.UUIDField()
    thread = models.OneToOneField(DoctorThread, on_delete=models.PROTECT, null=True)
    policy = models.ForeignKey(DoctorChatPolicy, on_delete=models.PROTECT)
    accepted_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["account", "policy"], condition=models.Q(thread__isnull=True),
                                    name="chat_professional_consent_unique"),
        ]


class DoctorChatMessage(models.Model):
    thread = models.ForeignKey(DoctorThread, on_delete=models.PROTECT)
    sender = models.UUIDField()
    content = models.BinaryField()
    mime = models.CharField(max_length=24, blank=True)
    sent_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=["thread", "id"])]


class DoctorChatHold(models.Model):
    thread = models.ForeignKey(DoctorThread, on_delete=models.PROTECT)
    case = models.ForeignKey(GovernanceCase, on_delete=models.PROTECT)
    released_at = models.DateTimeField(null=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["thread", "case"], name="chat_hold_unique")]


class DoctorChatAudit(models.Model):
    actor = models.UUIDField(null=True)
    action = models.CharField(max_length=32, choices=[
        ("thread_closed", "إنهاء المحادثة"), ("thread_started", "بدء المحادثة"),
        ("patient_consent", "موافقة المراجع"), ("professional_consent", "موافقة الطبيب"),
        ("provider_approved", "اعتماد الطبيب"), ("provider_suspended", "تعليق الطبيب"),
        ("policy_published", "نشر الإقرار"), ("retention_hold", "تثبيت الحفظ القانوني"),
        ("retention_release", "رفع الحفظ القانوني"), ("retention_set", "ضبط الاحتفاظ"),
        ("service_enabled", "تفعيل الخدمة"), ("service_disabled", "إيقاف الخدمة"),
        ("content_purged", "إتلاف محتوى المحادثة"),
    ])
    target = models.CharField(max_length=80)
    occurred_at = models.DateTimeField(auto_now_add=True)
