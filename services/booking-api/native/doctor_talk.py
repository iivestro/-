"""Authenticated Django API for the Arabic doctor conversation service."""
from datetime import timedelta

from cryptography.fernet import Fernet, InvalidToken, MultiFernet
from django.conf import settings
from django.core import signing
from django.db import models, transaction
from django.http import HttpResponse
from django.utils import timezone
from django.utils.crypto import constant_time_compare
from rest_framework import serializers
from rest_framework.exceptions import APIException, NotFound
from rest_framework.parsers import MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from .care_common import lock_active_patient, one, read, require
from .chat_images import Upload
from .http import ObjectParser
from .limits import SharedUserRateThrottle
from .models import (
    Account, DoctorTalkConsent, DoctorTalkEvent, DoctorTalkMessage, DoctorTalkPolicy,
    DoctorTalkProvider, DoctorTalkRoom, DoctorTalkTerms, Notice,
)
from .provider_credentials import reviewed_accounts
from .push import enqueue


DOCTOR_ROLES = ("talk_doctor",)
REFERRAL = "توجّه الآن إلى أقرب مستشفى أو اتصل بالإسعاف. لا تنتظر ردّاً عبر التطبيق."
CONSENT_SALT = "native.doctor_talk.terms.v1"


class Conflict(APIException):
    status_code = 409
    default_detail = "تعذر إكمال الإجراء بسبب تغيّر حالة الخدمة."


class Unavailable(APIException):
    status_code = 503
    default_detail = "خدمة تحدث مع طبيب غير متاحة حالياً."


def cipher():
    try:
        return MultiFernet([Fernet(key) for key in settings.HADER_TALK_TO_DOCTOR_KEYS])
    except (TypeError, ValueError) as exc:
        raise Unavailable() from exc


def service_blockers(request):
    missing = []
    if not settings.HADER_TALK_TO_DOCTOR_STAGING:
        if not settings.HADER_TALK_TO_DOCTOR_PRODUCTION:
            missing.append("لم يُفعّل تشغيل الخدمة في إعدادات الإنتاج.")
        if not settings.HADER_TALK_TO_DOCTOR_APPROVAL_REFERENCE:
            missing.append("مرجع اعتماد التشغيل غير مسجّل.")
    if not request.is_secure():
        missing.append("الاتصال الآمن مطلوب.")
    if not settings.MEDICAL_CLAMAV_HOST:
        missing.append("خادم فحص المرفقات غير مهيّأ.")
    try:
        cipher()
    except Unavailable:
        missing.append("مفاتيح تشفير المحادثة مفقودة أو غير صالحة.")
    return missing


def service_ready(request):
    return not service_blockers(request)


def policy(lock=False):
    rows = DoctorTalkPolicy.objects.select_for_update() if lock else DoctorTalkPolicy.objects
    return rows.get(pk=1)


def enabled(request, lock=False):
    if not service_ready(request) or not policy(lock).enabled:
        raise Unavailable()


def audit(user, action, reference=""):
    DoctorTalkEvent.objects.create(actor_id=user.pk, action=action, reference=str(reference))


def latest_terms(audience):
    return DoctorTalkTerms.objects.filter(audience=audience).latest("pk")


def terms_claim(user, terms):
    return [str(user.pk), terms.pk, terms.digest]


def offered_terms(user, terms):
    return {"title": terms.title, "text": terms.text, "version": terms.version,
            "proof": signing.dumps(terms_claim(user, terms), salt=CONSENT_SALT)}


def accepted(value):
    if value is not True:
        raise serializers.ValidationError("الموافقة الصريحة مطلوبة.")
    return value


class Acceptance(serializers.Serializer):
    agreed = serializers.JSONField(validators=[accepted])
    proof = serializers.CharField(max_length=512, trim_whitespace=False)


def verify_acceptance(request, terms):
    data = read(Acceptance, request)
    try:
        provided = signing.loads(data["proof"], salt=CONSENT_SALT, max_age=900)
    except signing.BadSignature as exc:
        raise Conflict("أعد فتح الإقرار واقرأ النسخة الحالية.") from exc
    if (not isinstance(provided, list) or len(provided) != 3
            or provided[:2] != terms_claim(request.user, terms)[:2]
            or not isinstance(provided[2], str) or not constant_time_compare(provided[2], terms.digest)):
        raise Conflict("أعد فتح الإقرار واقرأ النسخة الحالية.")


def qualified_doctors():
    return reviewed_accounts().filter(
        role__in=DOCTOR_ROLES, is_active=True, credential_verified=True,
        credential_expires__gte=timezone.localdate(),
    ).filter(
        models.Q(membership__isnull=True) |
        models.Q(membership__starts__lte=timezone.localdate(), membership__ends__gte=timezone.localdate())
    )


def available_doctors(terms):
    occupied = eligible_rooms().filter(doctor_id=models.OuterRef("doctor_id"))
    return DoctorTalkProvider.objects.filter(
        approved=True, terms=terms, available_until__gt=timezone.now(),
        doctor_id__in=qualified_doctors().values("id"),
    ).filter(
        models.Q(account_revision=models.F("doctor__session_revision")) |
        models.Q(account_revision__isnull=True, doctor__session_revision__isnull=True),
        ~models.Exists(occupied),
    ).order_by("available_until", "doctor_id")


def role_for(user):
    return "patient" if user.role == "patient" else "doctor"


def eligible_rooms():
    eligible = DoctorTalkProvider.objects.filter(
        approved=True, doctor_id=models.OuterRef("doctor_id"),
        doctor_id__in=qualified_doctors().values("id"),
    )
    # Compare a nullable account revision explicitly so reactivation cannot reopen an old room.
    return DoctorTalkRoom.objects.filter(
        ended_at__isnull=True, doctortalkconsent__isnull=False,
        patient_id__in=Account.objects.filter(role="patient", is_active=True).values("id"),
    ).filter(
        models.Exists(eligible.filter(doctor__session_revision=models.OuterRef("doctor_revision"))) |
        models.Exists(eligible.filter(doctor__session_revision__isnull=True)) &
        models.Q(doctor_revision__isnull=True)
    ).filter(
        models.Q(started_at__isnull=False) |
        models.Q(requested_at__gt=timezone.now() - timedelta(minutes=15))
    )


def own_rooms(user):
    return eligible_rooms().filter(**{f"{role_for(user)}_id": user.pk})


def room_payload(room, professional=False):
    if room is None:
        return None
    payload = {"id": str(room.pk), "started": room.started_at is not None}
    if professional:
        patient = Account.objects.filter(pk=room.patient_id, role="patient").first()
        if patient:
            payload["patient_name"] = patient.full_name
            payload["patient_age"] = patient.age
    return payload


class TalkView(APIView):
    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        require(request, "patient", *DOCTOR_ROLES)


class Status(TalkView):
    def get(self, request):
        if not service_ready(request) or not policy().enabled:
            return Response({"enabled": False, "available": False, "room": None, "terms": None})
        user = request.user
        professional = role_for(user) == "doctor"
        provider = None
        terms = latest_terms(role_for(user))
        if professional:
            provider = DoctorTalkProvider.objects.filter(
                doctor=user, approved=True, doctor_id__in=qualified_doctors().values("id"),
            ).first()
            if provider is None:
                return Response({"enabled": False, "available": False, "room": None, "terms": None})
            available = bool(provider.available_until and provider.available_until > timezone.now()
                             and provider.terms_id == terms.pk and provider.account_revision == user.session_revision)
        else:
            available = available_doctors(latest_terms("doctor")).exists()
        room = own_rooms(user).first()
        show_terms = provider.terms_id != terms.pk if provider else available and room is None
        return Response({"enabled": True, "available": available, "room": room_payload(room, professional),
                         "terms": offered_terms(user, terms) if show_terms else None})


class AvailabilityForm(serializers.Serializer):
    available = serializers.BooleanField()


class Availability(TalkView):
    @transaction.atomic
    def post(self, request):
        require(request, *DOCTOR_ROLES)
        enabled(request, lock=True)
        user = request.user
        provider = one(DoctorTalkProvider.objects.select_for_update().filter(
            approved=True, doctor_id__in=qualified_doctors().values("id")), doctor=user)
        current = latest_terms("doctor")
        available = read(AvailabilityForm, request)["available"]
        if available and provider.terms_id != current.pk:
            verify_acceptance(request, current)
            DoctorTalkConsent.objects.get_or_create(actor_id=user.pk, terms=current, room=None)
            provider.terms = current
            audit(user, "doctor_accepted", current.pk)
        provider.account_revision = user.session_revision
        provider.available_until = timezone.now() + timedelta(minutes=30) if available else None
        provider.save(update_fields=["account_revision", "terms", "available_until"])
        return Response(status=204)


class PatientDetails(serializers.Serializer):
    name = serializers.CharField(min_length=2, max_length=150)
    age = serializers.IntegerField(min_value=0, max_value=125)


class Start(TalkView):
    @transaction.atomic
    def post(self, request):
        require(request, "patient")
        lock_active_patient(request)
        enabled(request, lock=True)
        user = request.user
        terms = latest_terms("patient")
        verify_acceptance(request, terms)
        if "name" in request.data or "age" in request.data:
            details = read(PatientDetails, request)
            if details["name"] != user.full_name.strip() or details["age"] != user.age:
                raise serializers.ValidationError("أدخل اسمك وعمرك المسجلين في حسابك.")
        if own_rooms(user).exists():
            raise Conflict("لديك طلب محادثة قائم.")
        provider = available_doctors(latest_terms("doctor")).first()
        if provider is None:
            raise Conflict("لا يوجد طبيب متاح حالياً.")
        Account.objects.select_for_update().get(pk=provider.doctor_id)
        if not available_doctors(latest_terms("doctor")).filter(pk=provider.pk).exists():
            raise Conflict("لا يوجد طبيب متاح حالياً.")
        stale = DoctorTalkRoom.objects.filter(ended_at__isnull=True).filter(
            models.Q(patient_id=user.pk) | models.Q(doctor_id=provider.doctor_id)
        ).exclude(pk__in=eligible_rooms().values("pk"))
        close_rooms(stale, user, "expired")
        room = DoctorTalkRoom.objects.create(
            patient_id=user.pk, doctor_id=provider.doctor_id, doctor_revision=provider.account_revision)
        DoctorTalkConsent.objects.create(terms=terms, actor_id=user.pk, room=room)
        audit(user, "requested", room.pk)
        enqueue(Notice.objects.create(recipient_id=provider.doctor_id, title="طلب محادثة جديد",
                                      body="افتح حاضر برو للاطلاع على الطلب."))
        return Response(room_payload(room), status=201)


def close_rooms(rows, actor, action):
    now = timezone.now()
    for room in rows.select_for_update().order_by("pk"):
        room.ended_at = now
        room.save(update_fields=["ended_at"])
        audit(actor, action, room.pk)


class RoomAction(serializers.Serializer):
    action = serializers.ChoiceField(choices=["accept", "close", "refer"])


class Room(TalkView):
    @transaction.atomic
    def post(self, request, pk):
        enabled(request)
        room = one(own_rooms(request.user).select_for_update(of=("self",)), pk=pk)
        action = read(RoomAction, request)["action"]
        if action == "close":
            room.ended_at = timezone.now()
            room.save(update_fields=["ended_at"])
            audit(request.user, "closed", room.pk)
            return Response(status=204)
        require(request, *DOCTOR_ROLES)
        if action == "accept":
            if room.started_at is None:
                room.started_at = timezone.now()
                room.save(update_fields=["started_at"])
                audit(request.user, "started", room.pk)
        elif room.started_at is not None:
            DoctorTalkMessage.objects.create(room=room, sender="doctor", ciphertext=cipher().encrypt(REFERRAL.encode()))
            audit(request.user, "referred", room.pk)
        else:
            raise Conflict()
        return Response(room_payload(room))


class MessageForm(serializers.Serializer):
    text = serializers.CharField(max_length=2000)


class CursorForm(serializers.Serializer):
    before = serializers.IntegerField(min_value=1, max_value=2**63 - 1, required=False)


def decrypt(value, encryption):
    try:
        return encryption.decrypt(bytes(value))
    except InvalidToken as exc:
        raise Unavailable() from exc


class ImageRateThrottle(SharedUserRateThrottle):
    scope = "doctor_talk_image"
    rate = "8/min"

    def get_cache_key(self, request, view):
        if request.method == "POST" and (request.content_type or "").startswith("multipart/form-data"):
            return super().get_cache_key(request, view)
        return None


class Messages(TalkView):
    parser_classes = [ObjectParser, MultiPartParser]
    throttle_classes = [*TalkView.throttle_classes, ImageRateThrottle]

    def get(self, request, pk):
        enabled(request)
        room = one(own_rooms(request.user), pk=pk, started_at__isnull=False)
        cursor = CursorForm(data=request.query_params)
        cursor.is_valid(raise_exception=True)
        rows = DoctorTalkMessage.objects.filter(room=room)
        if before := cursor.validated_data.get("before"):
            rows = rows.filter(pk__lt=before)
        rows = list(rows.order_by("-pk").values(
            "pk", "sender", "created_at", "mime",
            payload=models.Case(models.When(mime="", then="ciphertext"), output_field=models.BinaryField()),
        )[:51])
        encryption = cipher()
        return Response({
            "before": str(rows[49]["pk"]) if len(rows) > 50 else None,
            "items": [
                {"id": str(row["pk"]), "sender": row["sender"], "mime": row["mime"],
                 "at": row["created_at"], "text": decrypt(row["payload"], encryption).decode()
                 if row["payload"] is not None else ""}
                for row in reversed(rows[:50])
            ],
        })

    def post(self, request, pk):
        enabled(request)
        if not own_rooms(request.user).filter(pk=pk, started_at__isnull=False).exists():
            raise NotFound()
        if (request.content_type or "").startswith("multipart/form-data"):
            mime, payload = read(Upload, request)["image"]
        else:
            mime, payload = "", read(MessageForm, request)["text"].encode()
        with transaction.atomic():
            enabled(request)
            room = one(own_rooms(request.user).select_for_update(of=("self",)), pk=pk, started_at__isnull=False)
            if mime and DoctorTalkMessage.objects.filter(room=room).exclude(mime="")[19:20].exists():
                raise Conflict("بلغت المحادثة الحد المسموح للصور.")
            DoctorTalkMessage.objects.create(
                room=room, sender=role_for(request.user), mime=mime, ciphertext=cipher().encrypt(payload))
        return Response(status=201)


class ImageDownload(TalkView):
    def get(self, request, pk, message):
        enabled(request)
        rooms = own_rooms(request.user).filter(pk=pk, started_at__isnull=False)
        row = one(DoctorTalkMessage.objects.filter(room__in=rooms).exclude(mime=""), pk=message)
        content = decrypt(row.ciphertext, cipher())
        return HttpResponse(content, content_type="application/octet-stream",
                            headers={"Content-Length": str(len(content)), "Content-Disposition": "attachment"})
