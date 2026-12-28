import uuid
from django.contrib.auth.models import AbstractUser
from django.db import models, transaction
from django.utils.crypto import salted_hmac
from django.utils import timezone


class Account(AbstractUser):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    role = models.CharField(max_length=32, default="patient", choices=[(r, r) for r in
        ("patient", "doctor", "center_doctor", "medical_center", "representative",
         "home_service_provider", "staff", "talk_doctor", "admin", "hospital")])
    full_name = models.CharField(max_length=150, blank=True)
    governorate = models.CharField(max_length=80, blank=True)
    age = models.PositiveSmallIntegerField(null=True)
    session_revision = models.UUIDField(null=True, editable=False)
    archived_at = models.DateTimeField(null=True, blank=True, editable=False)

    @transaction.atomic
    def set_portal_access(self, approved):
        if approved and self.archived_at is not None:
            return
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
        constraints = [models.CheckConstraint(condition=models.Q(archived_at__isnull=True) | models.Q(is_active=False),
                                              name="native_archived_account_inactive")]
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
    services = models.JSONField(default=list, blank=True)
    legacy_id = models.UUIDField(null=True, unique=True)
    account = models.OneToOneField(Account, primary_key=True, on_delete=models.PROTECT)
    kind = models.CharField(max_length=16, choices=[(v, v) for v in ("lab", "nurse_male", "nurse_female")])


ACTIVE_HOME_QUEUE_STATES = ("accepted", "confirmed", "en_route", "arrived")


class HomeRequest(models.Model):
    selected_services = models.JSONField(default=list, blank=True)
    created_at = models.DateTimeField(null=True, auto_now_add=True, db_index=True)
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


class Complaint(models.Model):
    owner = models.ForeignKey(Account, on_delete=models.CASCADE)
    kind = models.CharField(max_length=12, choices=[("complaint", "شكوى"), ("problem", "مشكلة")])
    body = models.TextField()
    image = models.BinaryField(blank=True, default=b"")
    mime = models.CharField(max_length=40, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)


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


class DoctorTalkPolicy(models.Model):
    enabled = models.BooleanField(default=False)
    retention_days = models.PositiveSmallIntegerField(null=True)
    retention_reference = models.CharField(max_length=90, blank=True)

    class Meta:
        constraints = [models.CheckConstraint(condition=models.Q(pk=1), name="doctor_talk_single_policy")]


class DoctorTalkTerms(models.Model):
    audience = models.CharField(max_length=7, choices=[("patient", "المراجع"), ("doctor", "الطبيب")])
    version = models.CharField(max_length=40)
    title = models.CharField(max_length=160)
    text = models.TextField()
    digest = models.CharField(max_length=64)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["audience", "version"], name="doctor_talk_terms_version")]


class DoctorTalkProvider(models.Model):
    specialty = models.CharField(max_length=180, blank=True)
    doctor = models.OneToOneField(Account, on_delete=models.CASCADE, primary_key=True)
    approved = models.BooleanField(default=False)
    available_until = models.DateTimeField(null=True)
    terms = models.ForeignKey(DoctorTalkTerms, null=True, on_delete=models.PROTECT)
    account_revision = models.UUIDField(null=True)

    class Meta:
        indexes = [models.Index(fields=["available_until"], condition=models.Q(approved=True),
                                name="doctor_talk_available")]


class DoctorTalkRoom(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    # Evidence uses stable IDs without blocking unrelated account erasure workflows.
    patient_id = models.UUIDField()
    doctor_id = models.UUIDField()
    doctor_revision = models.UUIDField(null=True)
    requested_at = models.DateTimeField(auto_now_add=True)
    started_at = models.DateTimeField(null=True)
    ended_at = models.DateTimeField(null=True, db_index=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["patient_id"], condition=models.Q(ended_at__isnull=True),
                                    name="doctor_talk_active_patient"),
            models.UniqueConstraint(fields=["doctor_id"], condition=models.Q(ended_at__isnull=True),
                                    name="doctor_talk_active_doctor"),
        ]


class DoctorTalkConsent(models.Model):
    terms = models.ForeignKey(DoctorTalkTerms, on_delete=models.PROTECT)
    actor_id = models.UUIDField()
    room = models.OneToOneField(DoctorTalkRoom, null=True, on_delete=models.PROTECT)
    accepted_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        permissions = [("review_doctortalkconsent", "Can review doctor chat consent evidence")]
        constraints = [
            models.UniqueConstraint(fields=["actor_id", "terms"], condition=models.Q(room__isnull=True),
                                    name="doctor_talk_professional_consent"),
        ]


class DoctorTalkMessage(models.Model):
    room = models.ForeignKey(DoctorTalkRoom, on_delete=models.PROTECT)
    sender = models.CharField(max_length=7, choices=[("patient", "المراجع"), ("doctor", "الطبيب")])
    ciphertext = models.BinaryField(editable=False)
    mime = models.CharField(max_length=30, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=["room", "-id"], name="doctor_talk_message_cursor")]


class DoctorTalkCase(models.Model):
    room = models.ForeignKey(DoctorTalkRoom, on_delete=models.PROTECT)
    kind = models.CharField(max_length=9, choices=[
        ("complaint", "شكوى"), ("incident", "حادث"), ("legal", "أمر قانوني"),
    ])
    reference = models.CharField(max_length=90)
    opened_at = models.DateTimeField(auto_now_add=True)
    resolved_at = models.DateTimeField(null=True)
    release_reference = models.CharField(max_length=90, blank=True)


class DoctorTalkEvent(models.Model):
    actor_id = models.UUIDField()
    action = models.CharField(max_length=32)
    reference = models.CharField(max_length=90)
    occurred_at = models.DateTimeField(auto_now_add=True)

    @property
    def label(self):
        return {
            "doctor_accepted": "موافقة الطبيب", "requested": "طلب محادثة", "started": "بدء المحادثة",
            "closed": "إنهاء المحادثة", "referred": "توجيه إلى المستشفى", "expired": "انتهاء صلاحية المحادثة",
            "service_closed": "إنهاء المحادثة بعد إيقاف الخدمة",
            "provider_closed": "إنهاء المحادثة بعد تعليق الطبيب",
            "service_enabled": "تفعيل الخدمة", "service_disabled": "إيقاف الخدمة",
            "provider_approved": "تفعيل الطبيب", "provider_suspended": "تعليق الطبيب",
            "terms_published": "نشر نسخة إقرار", "retention_recorded": "توثيق قرار الاحتفاظ",
            "case_opened": "فتح معاملة وتثبيت الحفظ", "case_resolved": "إغلاق المعاملة ورفع الحفظ",
            "evidence_viewed": "عرض أدلة الموافقات",
        }.get(self.action, "إجراء محفوظ")


class MedicalAccessAudit(models.Model):
    """Restricted, append-only evidence of authorized medical record access."""
    actor_id = models.UUIDField()
    patient_id = models.UUIDField(db_index=True)
    object_id = models.CharField(max_length=64, blank=True)
    route = models.CharField(max_length=160)
    method = models.CharField(max_length=8)
    request_id = models.CharField(max_length=32, unique=True)
    network_fingerprint = models.CharField(max_length=64, blank=True)
    occurred_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        permissions = [("review_medicalaccessaudit", "Can review medical access evidence")]
        indexes = [models.Index(fields=["patient_id", "-occurred_at"], name="medical_access_patient_time")]


class Delegation(models.Model):
    account = models.OneToOneField(Account, primary_key=True, on_delete=models.PROTECT)
    creator = models.ForeignKey(Account, related_name="+", on_delete=models.PROTECT)
    permissions = models.JSONField(default=list)


class UserManagementGate(models.Model):
    id = models.PositiveSmallIntegerField(primary_key=True, default=1, editable=False)
    password_hash = models.CharField(max_length=256)
    failed_attempts = models.PositiveSmallIntegerField(default=0)
    blocked_until = models.DateTimeField(null=True, blank=True)


class AdministrationEvent(models.Model):
    actor_id = models.UUIDField()
    created = models.DateTimeField(auto_now_add=True)
    operation = models.CharField(max_length=180)
    status = models.PositiveSmallIntegerField()

    class Meta:
        indexes = [models.Index(fields=["actor_id", "-id"], name="admin_events_by_actor")]


class LicenseFile(models.Model):
    provider = models.ForeignKey(Account, on_delete=models.CASCADE)
    uploader = models.ForeignKey(Account, related_name="+", on_delete=models.PROTECT)
    kind = models.CharField(max_length=16)
    mime = models.CharField(max_length=60)
    content = models.BinaryField()
    created = models.DateTimeField(auto_now_add=True)


class HospitalProfile(models.Model):
    account = models.OneToOneField(Account, primary_key=True, on_delete=models.CASCADE)
    ambulance_phone = models.CharField(max_length=16)
    approved = models.BooleanField(default=False)


class AmbulanceRequest(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    hospital = models.ForeignKey(HospitalProfile, on_delete=models.CASCADE)
    patient = models.ForeignKey(Account, on_delete=models.CASCADE)
    name = models.CharField(max_length=150)
    latitude = models.DecimalField(max_digits=9, decimal_places=6, null=True)
    longitude = models.DecimalField(max_digits=9, decimal_places=6, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    status = models.CharField(max_length=16, default="pending")

    class Meta:
        indexes = [models.Index(fields=["hospital", "-created_at"], name="ambulance_hospital_time")]
