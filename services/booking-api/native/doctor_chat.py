"""Participant-only API for تحدث مع طبيب."""

from cryptography.fernet import InvalidToken
from django.conf import settings
from django.db import transaction
from django.http import Http404, HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.views.decorators.debug import sensitive_variables
from rest_framework import serializers
from rest_framework.exceptions import APIException, PermissionDenied, ValidationError
from rest_framework.parsers import MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from .chat_images import Upload
from .doctor_chat_policy import REFERRAL
from .doctor_chat_services import (
    active_participants,
    approved_doctors,
    audit,
    availability_deadline,
    available_doctors,
    eligible_doctors,
    pending_cutoff,
    shared_control,
    cipher,
    close_threads,
    control,
    deployment_allowed,
)
from .http import ObjectParser
from .limits import SharedUserRateThrottle
from .models import Account, DoctorChatConsent, DoctorChatMessage, DoctorThread

PRO_ROLES = ("doctor", "center_doctor")


class ChatConflict(APIException):
    status_code = 409


class ChatWriteRate(SharedUserRateThrottle):
    scope = "doctor_chat_write"

    def get_rate(self):
        return "40/min"

    def allow_request(self, request, view):
        return request.method in ("GET", "HEAD", "OPTIONS") or super().allow_request(request, view)


class ChatAcceptance(serializers.Serializer):
    version = serializers.IntegerField(min_value=1)
    digest = serializers.RegexField(r"^[a-f0-9]{64}\Z")

    def validate(self, attrs):
        if self.initial_data.get("accepted") is not True:
            raise ValidationError("الموافقة الصريحة مطلوبة.")
        return attrs


class ChatContent(serializers.Serializer):
    body = serializers.CharField(max_length=2000)


def accepting(data, policy):
    form = ChatAcceptance(data=data)
    form.is_valid(raise_exception=True)
    if (form.validated_data["version"], form.validated_data["digest"]) != (
        policy.version,
        policy.digest,
    ):
        raise ChatConflict("تغيّر الإقرار. راجع الإصدار المعروض من جديد.")


def policy_json(policy):
    return {"version": policy.version, "digest": policy.digest, "body": policy.body}


def thread_json(thread):
    return {"id": thread.pk, "started": thread.started_at is not None} if thread else None


def pending_valid(thread):
    return thread.started_at is not None or thread.requested_at > pending_cutoff()


class ChatAPI(APIView):
    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if request.user.role not in ("patient", *PRO_ROLES):
            raise PermissionDenied()
        if not deployment_allowed() or not request.is_secure():
            raise Http404()

    def get_throttles(self):
        return [*super().get_throttles(), ChatWriteRate()]

    @staticmethod
    def chat_config(*, lock=False, reserve=False):
        config = shared_control() if reserve else control(lock=lock)
        if not config.enabled:
            raise Http404()
        return config


def my_threads(user):
    field = "patient" if user.role == "patient" else "doctor"
    return DoctorThread.objects.filter(**{field: user.pk}, ended_at=None)


def professional(user, *, lock=False):
    if user.role not in PRO_ROLES:
        raise PermissionDenied()
    rows = approved_doctors()
    if lock:
        rows = rows.select_for_update()
    return get_object_or_404(rows, pk=user.pk)


def thread_access(user, thread_id, config, *, lock=False, started=False):
    threads = my_threads(user)
    if lock:
        threads = threads.select_for_update()
    thread = get_object_or_404(threads, pk=thread_id)
    if not active_participants(thread) or not pending_valid(thread):
        raise Http404()
    if not DoctorChatConsent.objects.filter(
        thread=thread, account=thread.patient, policy=config.patient_policy
    ).exists():
        raise PermissionDenied()
    if not DoctorChatConsent.objects.filter(
        account=thread.doctor, thread=None, policy=config.doctor_policy
    ).exists():
        raise PermissionDenied()
    if started and thread.started_at is None:
        raise ChatConflict("طلب المحادثة بانتظار قبول الطبيب.")
    return thread


class DoctorChatStatus(ChatAPI):
    def get(self, request):
        config = self.chat_config()
        thread = my_threads(request.user).first()
        if thread and (not pending_valid(thread) or not active_participants(thread)):
            thread = None
        if request.user.role == "patient":
            return Response(
                {
                    "available": available_doctors(config.doctor_policy).exists(),
                    "policy": policy_json(config.patient_policy),
                    "thread": thread_json(thread),
                }
            )
        provider = professional(request.user)
        return Response(
            {
                "available": bool(
                    provider.available_until and provider.available_until > timezone.now()
                ),
                "accepted": DoctorChatConsent.objects.filter(
                    account=request.user.pk,
                    thread=None,
                    policy=config.doctor_policy,
                ).exists(),
                "policy": policy_json(config.doctor_policy),
                "thread": thread_json(thread),
            }
        )


class DoctorChatStart(ChatAPI):
    @transaction.atomic
    def post(self, request):
        config = self.chat_config(reserve=True)
        if request.user.role != "patient":
            raise PermissionDenied()
        accepting(request.data, config.patient_policy)
        patient = get_object_or_404(
            Account.objects.select_for_update(), pk=request.user.pk, role="patient", is_active=True
        )
        if patient.session_revision != request.user.session_revision:
            raise PermissionDenied()
        existing = my_threads(patient).first()
        if existing and pending_valid(existing) and active_participants(existing):
            return Response(thread_json(existing))
        if existing:
            close_threads(my_threads(patient))
        doctor = reserve_doctor(config.doctor_policy)
        thread = DoctorThread.objects.create(
            patient=patient.pk,
            doctor=doctor.pk,
            patient_revision=patient.session_revision,
            doctor_revision=doctor.session_revision,
        )
        DoctorChatConsent.objects.create(
            thread=thread, account=patient.pk, policy=config.patient_policy
        )
        audit("patient_consent", thread.pk, patient.pk)
        return Response(thread_json(thread), status=201)


def reserve_doctor(policy):
    available = available_doctors(policy)
    provider = available.select_for_update(skip_locked=True).order_by("pk").first()
    if provider is None:
        raise ChatConflict("لا يوجد طبيب متاح حالياً.")
    # Recheck against a fresh snapshot after obtaining the row lock.
    if not available.filter(pk=provider.pk).exists():
        raise ChatConflict("لا يوجد طبيب متاح حالياً.")
    eligible = Account.objects.select_for_update().filter(pk__in=eligible_doctors().values("pk"))
    doctor = get_object_or_404(eligible, pk=provider.pk)
    close_threads(
        DoctorThread.objects.filter(
            doctor=doctor.pk,
            started_at=None,
            requested_at__lte=pending_cutoff(),
        )
    )
    return doctor


class DoctorChatProfessionalConsent(ChatAPI):
    @transaction.atomic
    def post(self, request):
        config = self.chat_config(lock=True)
        professional(request.user)
        accepting(request.data, config.doctor_policy)
        consent, created = DoctorChatConsent.objects.get_or_create(
            account=request.user.pk,
            policy=config.doctor_policy,
            thread=None,
        )
        if created:
            audit("professional_consent", consent.pk, request.user.pk)
        return Response(status=204)


class DoctorChatAvailability(ChatAPI):
    @transaction.atomic
    def post(self, request):
        config = self.chat_config(lock=True)
        provider = professional(request.user, lock=True)
        available = request.data.get("available")
        if type(available) is not bool:
            raise ValidationError("حدد حالة التوفر.")
        if not DoctorChatConsent.objects.filter(
            account=request.user.pk,
            policy=config.doctor_policy,
            thread=None,
        ).exists():
            raise PermissionDenied()
        existing = my_threads(request.user).first()
        if existing and (not pending_valid(existing) or not active_participants(existing)):
            close_threads(my_threads(request.user))
        provider.available_until = availability_deadline() if available else None
        provider.save(update_fields=["available_until"])
        # Setting unavailable stops new requests. An ongoing conversation remains accessible.
        return Response(status=204)


class DoctorChatDecision(ChatAPI):
    @transaction.atomic
    def post(self, request, pk):
        config = self.chat_config()
        professional(request.user)
        thread = thread_access(request.user, pk, config, lock=True)
        if thread.started_at is None:
            thread.started_at = timezone.now()
            thread.save(update_fields=["started_at"])
            audit("thread_started", pk, request.user.pk)
        return Response(thread_json(thread))


class DoctorChatEnd(ChatAPI):
    @transaction.atomic
    def post(self, request, pk):
        config = self.chat_config()
        thread_access(request.user, pk, config, lock=True)
        close_threads(my_threads(request.user).filter(pk=pk), actor=request.user.pk)
        return Response(status=204)


class DoctorChatMessages(ChatAPI):
    parser_classes = [ObjectParser, MultiPartParser]

    @transaction.atomic
    @sensitive_variables()
    def get(self, request, pk):
        thread = thread_access(request.user, pk, self.chat_config(), lock=True, started=True)
        rows = DoctorChatMessage.objects.filter(thread=thread).defer("content").order_by("-pk")
        before = request.query_params.get("before")
        if before is not None:
            cursor = serializers.IntegerField(min_value=1, max_value=2**63 - 1).run_validation(
                before
            )
            rows = rows.filter(pk__lt=cursor)
        page = list(rows[:41])
        previous = str(page[39].pk) if len(page) > 40 else None
        rows = page[:40]
        encrypted = dict(
            DoctorChatMessage.objects.filter(
                pk__in=[row.pk for row in rows if not row.mime],
            ).values_list("pk", "content")
        )
        crypto = cipher(settings.HADER_DOCTOR_CHAT_KEYS)
        try:
            messages = [
                {
                    "id": str(row.pk),
                    "mine": row.sender == request.user.pk,
                    "mime": row.mime,
                    "body": ""
                    if row.mime
                    else crypto.decrypt(bytes(encrypted[row.pk])).decode("utf-8"),
                    "sentAt": row.sent_at,
                }
                for row in reversed(rows)
            ]
        except (InvalidToken, KeyError):
            raise APIException("تعذر تحميل المحادثة.") from None
        return Response({"messages": messages, "previous": previous})

    @sensitive_variables()
    def post(self, request, pk):
        thread_access(request.user, pk, self.chat_config(), started=True)
        mime, content = self.read_content(request)
        with transaction.atomic():
            thread = thread_access(request.user, pk, self.chat_config(), lock=True, started=True)
            messages = DoctorChatMessage.objects.filter(thread=thread)
            if messages.count() >= 500 or mime and messages.exclude(mime="").count() >= 20:
                raise ChatConflict("بلغت المحادثة الحد المسموح للرسائل أو الصور.")
            DoctorChatMessage.objects.create(
                thread=thread,
                sender=request.user.pk,
                mime=mime,
                content=cipher(settings.HADER_DOCTOR_CHAT_KEYS).encrypt(content),
            )
        return Response(status=201)

    @staticmethod
    @sensitive_variables()
    def read_content(request):
        if request.content_type.startswith("multipart/form-data"):
            form = Upload(data=request.data)
            form.is_valid(raise_exception=True)
            return form.validated_data["image"]
        if request.data.get("refer") is True and request.user.role in PRO_ROLES:
            return "", REFERRAL.encode("utf-8")
        form = ChatContent(data=request.data)
        form.is_valid(raise_exception=True)
        return "", form.validated_data["body"].encode("utf-8")


class DoctorChatImage(ChatAPI):
    @transaction.atomic
    @sensitive_variables()
    def get(self, request, pk, message):
        thread = thread_access(request.user, pk, self.chat_config(), lock=True, started=True)
        row = get_object_or_404(
            DoctorChatMessage,
            thread=thread,
            pk=message,
            mime__in=("image/jpeg", "image/png", "image/webp"),
        )
        try:
            content = cipher(settings.HADER_DOCTOR_CHAT_KEYS).decrypt(bytes(row.content))
        except InvalidToken:
            raise APIException("تعذر تحميل الصورة.") from None
        return HttpResponse(
            content,
            content_type="application/octet-stream",
            headers={
                "Content-Length": len(content),
                "Content-Disposition": 'attachment; filename="medical-image"',
            },
        )
