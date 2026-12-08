from .push import enqueue
from datetime import datetime
from django.conf import settings
from django.contrib.auth.password_validation import validate_password
from django.contrib.auth.tokens import default_token_generator
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.mail import send_mail
from django.urls import reverse
from django.db import IntegrityError, transaction
from django.db.models import (
    Case,
    Count,
    Exists,
    F,
    IntegerField,
    Max,
    OuterRef,
    Q,
    Subquery,
    Value,
    When,
)
from django.db.models.functions import Coalesce
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect
from rest_framework import serializers
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView
from booking.contracts import BAGHDAD
from .care import listing, one, read, require
from .models import (
    Account,
    Appointment,
    Clinic,
    HomeProvider,
    Membership,
    Notice,
    NoticeRead,
    QueueEntry,
)


class InviteData(serializers.Serializer):
    email = serializers.EmailField(max_length=150)
    role = serializers.ChoiceField(
        choices=[
            "doctor",
            "center_doctor",
            "medical_center",
            "home_service_provider",
            "representative",
        ]
    )
    full_name = serializers.CharField(max_length=150)
    governorate = serializers.CharField(max_length=80)
    center = serializers.UUIDField(required=False)
    daily_limit = serializers.IntegerField(min_value=1, max_value=1000, required=False)
    provider_kind = serializers.ChoiceField(
        choices=["lab", "nurse_male", "nurse_female"], required=False
    )


class Invite(APIView):
    @transaction.atomic
    def post(self, request):
        require(request, "admin")
        data = read(InviteData, request)
        email = data["email"].lower()
        role = data["role"]
        if (role == "center_doctor") != ("center" in data) or (role == "home_service_provider") != (
            "provider_kind" in data
        ):
            raise ValidationError("Invalid provider details.")
        # Idempotent provisioning permits retry after a mail transport failure.
        account, created = Account.objects.get_or_create(
            username=email,
            defaults={
                "email": email,
                "role": role,
                "is_active": False,
                "full_name": data["full_name"],
                "governorate": data["governorate"],
            },
        )
        if created:
            account.set_unusable_password()
            account.save(update_fields=["password"])
            if role in ("doctor", "center_doctor"):
                center = (
                    one(Account.objects, pk=data["center"], role="medical_center")
                    if "center" in data
                    else None
                )
                Clinic.objects.create(
                    doctor=account, center=center, daily_limit=data.get("daily_limit", 30)
                )
            if role == "home_service_provider":
                HomeProvider.objects.create(account=account, kind=data["provider_kind"])
        elif account.is_active or account.has_usable_password() or account.role != role:
            return Response(status=409)
        token = default_token_generator.make_token(account)
        link = request.build_absolute_uri(reverse("portal-activate", query={"account": account.pk}))
        message = f"فعّل حساب حاضر عبر الرابط التالي:\n{link}\n\nمعرّف الحساب: {account.pk}\nرمز الدعوة: {token}"
        if settings.HADER_MOBILE_ADMIN_ONLY and settings.HADER_NATIVE_ONBOARDING_ONLY:
            message = (
                f"افتح تطبيق حاضر برو واختر تفعيل دعوة الإدارة.\n"
                f"معرّف الحساب: {account.pk}\nرمز الدعوة: {token}"
            )
        transaction.on_commit(
            lambda: send_mail(
                "HADER account invitation", message, settings.DEFAULT_FROM_EMAIL, [email]
            )
        )
        return Response({"id": account.pk}, status=201 if created else 200)


class ProfessionalData(InviteData):
    role = serializers.ChoiceField(choices=["doctor", "center_doctor", "medical_center"])
    password = serializers.CharField(trim_whitespace=False, max_length=128, write_only=True)


class CreateProfessional(APIView):
    @transaction.atomic
    def post(self, request):
        require(request, "admin")
        data = read(ProfessionalData, request)
        role, email = data["role"], data["email"].lower()
        if (role == "center_doctor") != ("center" in data) or "provider_kind" in data:
            raise ValidationError("Invalid provider details.")
        center = (
            one(Account.objects, pk=data["center"], role="medical_center")
            if "center" in data
            else None
        )
        account = Account.objects.select_for_update().filter(username=email).first()
        created = account is None
        if created:
            account = Account(
                username=email,
                email=email,
                role=role,
                full_name=data["full_name"],
                governorate=data["governorate"],
                is_active=True,
            )
        elif account.role != role or account.is_active or account.has_usable_password():
            return Response(status=409)
        elif (
            role in ("doctor", "center_doctor")
            and not Clinic.objects.filter(doctor=account, center=center).exists()
        ):
            return Response(status=409)
        try:
            validate_password(data["password"], account)
        except DjangoValidationError as exc:
            raise ValidationError({"password": exc.messages})
        account.set_password(data["password"])
        try:
            with transaction.atomic():
                if created:
                    account.save(force_insert=True)
                    if role in ("doctor", "center_doctor"):
                        Clinic.objects.create(
                            doctor=account, center=center, daily_limit=data.get("daily_limit", 30)
                        )
                else:
                    account.save(update_fields=["password"])
                    account.set_portal_access(True)
        except IntegrityError:
            return Response(status=409)
        return Response({"id": account.pk}, status=201 if created else 200)


class ActivationData(serializers.Serializer):
    account_id = serializers.UUIDField()
    token = serializers.CharField(max_length=128)
    password = serializers.CharField(trim_whitespace=False, max_length=128)


class Activate(APIView):
    permission_classes = [AllowAny]

    @method_decorator(csrf_protect)
    @transaction.atomic
    def post(self, request):
        data = read(ActivationData, request)
        account = (
            Account.objects.select_for_update()
            .filter(pk=data["account_id"], is_active=False)
            .first()
        )
        if (
            not account
            or account.role == "emergency_doctor"
            or account.has_usable_password()
            or not default_token_generator.check_token(account, data["token"])
        ):
            raise ValidationError("Invalid invitation.")
        try:
            validate_password(data["password"], account)
        except DjangoValidationError as exc:
            raise ValidationError({"password": exc.messages})
        account.set_password(data["password"])
        account.is_active = True
        account.save(update_fields=["is_active", "password"])
        return Response(status=204)


class MembershipData(serializers.Serializer):
    starts = serializers.DateField()
    ends = serializers.DateField()


class Subscriptions(APIView):
    @transaction.atomic
    def put(self, request, pk):
        require(request, "admin")
        data = read(MembershipData, request)
        if data["ends"] < data["starts"]:
            raise ValidationError("Invalid dates.")
        account = one(
            Account.objects.select_for_update().exclude(role__in=["admin", "patient"]), pk=pk
        )
        Membership.objects.update_or_create(account=account, defaults=data)
        return Response(status=204)


class Inbox(APIView):
    def visible(self, request):
        return Notice.objects.filter(
            Q(recipient=request.user) | Q(recipient__isnull=True, audience=request.user.role)
        )

    def get(self, request):
        rows = self.visible(request).annotate(
            is_read=Exists(
                NoticeRead.objects.filter(account=request.user, notice_id=OuterRef("pk"))
            )
        )
        return listing(request, rows, "id", "title", "body", "created_at", "is_read")

    def put(self, request, pk):
        row = one(self.visible(request), pk=pk)
        NoticeRead.objects.get_or_create(notice=row, account=request.user)
        return Response(status=204)


class QueueCandidates(APIView):
    def get(self, request):
        require(request, "doctor", "center_doctor", "medical_center")
        day = datetime.now(BAGHDAD).date()
        rows = (
            Appointment.objects.filter(
                Q(clinic__doctor=request.user) | Q(clinic__center=request.user),
                requested_date=day,
                status="confirmed",
            )
            .filter(~Exists(QueueEntry.objects.filter(appointment_id=OuterRef("pk"))))
            .annotate(
                patient_name=F("patient__full_name"),
                provider_name=F("clinic__doctor__full_name"),
            )
        )
        return listing(
            request,
            rows,
            "id",
            "requested_date",
            "appointment_at",
            "status",
            "patient_name",
            "provider_name",
        )


class Queue(APIView):
    def get(self, request):
        day = datetime.now(BAGHDAD).date()
        rows = QueueEntry.objects.filter(day=day)
        if request.user.role == "patient":
            rows = rows.filter(appointment__patient=request.user)
        else:
            require(request, "doctor", "center_doctor", "medical_center")
            rows = rows.filter(Q(clinic__doctor=request.user) | Q(clinic__center=request.user))
        active_ahead = (
            QueueEntry.objects.filter(
                day=OuterRef("day"),
                clinic_id=OuterRef("clinic_id"),
                number__lt=OuterRef("number"),
                status__in=["waiting", "called"],
            )
            .order_by()
            .values("clinic_id")
            .annotate(total=Count("pk"))
            .values("total")
        )
        rows = rows.annotate(
            ahead=Case(
                When(status="waiting", then=Coalesce(Subquery(active_ahead), Value(0))),
                default=Value(0),
                output_field=IntegerField(),
            ),
            patient_name=F("appointment__patient__full_name"),
            provider_name=F("clinic__doctor__full_name"),
        )
        return listing(
            request,
            rows,
            "id",
            "number",
            "status",
            "day",
            "appointment_id",
            "ahead",
            "patient_name",
            "provider_name",
        )

    @transaction.atomic
    def post(self, request, pk):
        require(request, "doctor", "center_doctor", "medical_center")
        day = datetime.now(BAGHDAD).date()
        rows = Appointment.objects.filter(
            Q(clinic__doctor=request.user) | Q(clinic__center=request.user)
        )
        booking = one(
            rows.select_for_update(of=("self",)), pk=pk, requested_date=day, status="confirmed"
        )
        clinic = Clinic.objects.select_for_update().get(pk=booking.clinic_id)
        if QueueEntry.objects.filter(appointment=booking).exists():
            return Response(status=409)
        last = (
            QueueEntry.objects.filter(clinic=clinic, day=day).aggregate(last=Max("number"))["last"]
            or 0
        )
        entry = QueueEntry.objects.create(
            appointment=booking, clinic=clinic, day=day, number=last + 1
        )
        return Response({"id": entry.pk, "number": entry.number}, 201)

    @transaction.atomic
    def patch(self, request, pk):
        require(request, "doctor", "center_doctor", "medical_center")
        rows = QueueEntry.objects.filter(
            Q(clinic__doctor=request.user) | Q(clinic__center=request.user)
        )
        # Use the same appointment -> queue lock order as cancellation. Re-read after locking.
        candidate = one(rows, pk=pk, day=datetime.now(BAGHDAD).date())
        booking = one(
            Appointment.objects.select_for_update(of=("self",)), pk=candidate.appointment_id
        )
        entry = one(rows.select_for_update(of=("self",)), pk=pk, day=datetime.now(BAGHDAD).date())
        state = request.data.get("status")
        if state not in ("called", "completed", "cancelled"):
            raise ValidationError("Invalid status.")
        if state not in {
            "waiting": ["called", "cancelled"],
            "called": ["completed", "cancelled"],
        }.get(entry.status, []):
            return Response(status=409)
        if state == "called":
            Clinic.objects.select_for_update().get(pk=entry.clinic_id)
            if (
                booking.status != "confirmed"
                or QueueEntry.objects.filter(
                    clinic_id=entry.clinic_id, day=entry.day, status="called"
                )
                .exclude(pk=pk)
                .exists()
            ):
                return Response(status=409)
        entry.status = state
        entry.save(update_fields=["status"])
        if state == "called":
            enqueue(
                Notice.objects.create(recipient_id=entry.appointment.patient_id, body="حان دورك")
            )
        return Response(status=204)
