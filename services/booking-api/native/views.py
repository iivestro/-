import re
from datetime import timedelta
from functools import lru_cache
import boto3
from botocore.exceptions import BotoCoreError, ClientError
from django.conf import settings
from django.contrib.auth import authenticate, logout
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from django.db.models import Count, Sum
from django.http import FileResponse
from django.middleware.csrf import get_token
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect
from rest_framework import serializers
from rest_framework.exceptions import APIException, AuthenticationFailed, NotFound
from rest_framework.parsers import MultiPartParser
from rest_framework.permissions import AllowAny, BasePermission
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.pagination import CursorPagination
from .admin_mfa import complete_login
from .medical_files import validate_upload
from .models import Account, Appointment, Clinic, History, HomeProvider, Membership, Record, RepresentativeProfile


class Registration(serializers.Serializer):
    phone = serializers.RegexField(r"^(?:07[0-9]{9}|\+9647[0-9]{9})$")
    password = serializers.CharField(trim_whitespace=False, max_length=128)
    full_name = serializers.CharField(max_length=150)
    governorate = serializers.CharField(max_length=80)
    age = serializers.IntegerField(min_value=0, max_value=125)


def identifier(value):
    return "+964" + value[1:] if re.fullmatch(r"07[0-9]{9}", value) else value


def session_response(request, account):
    # Only the current authenticated identity; never serialize credentials or another account.
    data = None
    role = None
    if account.is_authenticated:
        role = account.role
        data = {"id": account.pk, "full_name": account.full_name, "governorate": account.governorate}
        if role in ("doctor", "center_doctor"):
            data["clinic"] = Clinic.objects.filter(doctor=account).values(
                "doctor_id", "legacy_id", "center_id").first()
        elif role == "home_service_provider":
            data["provider"] = HomeProvider.objects.filter(account=account).values(
                "account_id", "legacy_id", "kind").first()
        if role == "representative":
            data["representative"] = RepresentativeProfile.objects.filter(account=account).values(
                "status", "employer_type", "employer_name").first()
        if role not in ("patient", "admin"):
            data["membership"] = Membership.objects.filter(account=account).values("starts", "ends").first()
    return Response({"csrfToken": get_token(request), "role": role, "account": data},
                    headers={"Cache-Control": "private, no-store"})


class Session(APIView):
    permission_classes = [AllowAny]

    def get(self, request):
        return session_response(request, request.user)

    @method_decorator(csrf_protect)
    def post(self, request):
        name, password = request.data.get("identifier"), request.data.get("password")
        if (not isinstance(name, str) or not isinstance(password, str)
                or not 0 < len(name.strip()) <= 150 or not 0 < len(password) <= 128):
            raise AuthenticationFailed()
        account = authenticate(request, username=identifier(name.strip()), password=password)
        if account is None or not complete_login(request, account, request.data.get("otp")):
            raise AuthenticationFailed()
        return session_response(request, account)

    @method_decorator(csrf_protect)
    def delete(self, request):
        logout(request)
        return Response(status=204)


class Register(APIView):
    permission_classes = [AllowAny]

    @method_decorator(csrf_protect)
    def post(self, request):
        form = Registration(data=request.data)
        form.is_valid(raise_exception=True)
        fields = dict(form.validated_data)
        account = Account(username=identifier(fields.pop("phone")), role="patient",
                          **{k: fields[k] for k in ("age", "governorate", "full_name")})
        try:
            validate_password(fields["password"], account)
        except DjangoValidationError as exc:
            raise serializers.ValidationError({"password": exc.messages})
        account.set_password(fields["password"])
        try:
            with transaction.atomic():
                account.save(force_insert=True)
        except IntegrityError:
            raise serializers.ValidationError("Registration unavailable.")
        return Response(status=201)


class PatientOnly(BasePermission):
    def has_permission(self, request, view):
        return request.user.is_authenticated and request.user.role == "patient"


class HistoryForm(serializers.Serializer):
    chronic_conditions = serializers.CharField(max_length=8000, allow_blank=True)
    current_complaints = serializers.CharField(max_length=8000, allow_blank=True)
    updated_at = serializers.DateTimeField(read_only=True)


class PatientHistory(APIView):
    permission_classes = [PatientOnly]

    def get(self, request):
        row = History.objects.filter(patient=request.user).first()
        return Response({"data": HistoryForm(row).data if row else None})

    def put(self, request):
        form = HistoryForm(data=request.data)
        form.is_valid(raise_exception=True)
        row, _ = History.objects.update_or_create(patient=request.user, defaults=form.validated_data)
        return Response({"data": HistoryForm(row).data})


@lru_cache
def storage():
    return boto3.client("s3", endpoint_url=settings.S3_ENDPOINT)


class RecordForm(serializers.Serializer):
    title = serializers.CharField(max_length=180)
    file = serializers.FileField(write_only=True)
    record_date = serializers.DateField(required=False, allow_null=True)
    file_name = serializers.CharField(read_only=True)
    mime_type = serializers.CharField(read_only=True)
    file_size = serializers.IntegerField(read_only=True)
    id = serializers.UUIDField(read_only=True)
    created_at = serializers.DateTimeField(read_only=True)


class RecordPages(CursorPagination):
    page_size = 50
    ordering = ("-created_at", "-id")


class RecordStorageUnavailable(APIException):
    status_code = 503
    default_detail = "Medical record storage is temporarily unavailable."


class RecordQuotaExceeded(APIException):
    status_code = 413
    default_detail = "Patient medical record storage quota exceeded."


class PatientRecords(APIView):
    parser_classes = [MultiPartParser]
    permission_classes = [PatientOnly]

    def get(self, request):
        pages = RecordPages()
        rows = pages.paginate_queryset(Record.objects.filter(patient=request.user), request)
        return pages.get_paginated_response(RecordForm(rows, many=True).data)

    @transaction.atomic
    def post(self, request):
        form = RecordForm(data=request.data)
        form.is_valid(raise_exception=True)
        upload = form.validated_data["file"]
        # Serialize quota checks for the same patient, including concurrent uploads.
        Account.objects.select_for_update().only("id").get(pk=request.user.pk)
        used = Record.objects.filter(patient=request.user).aggregate(count=Count("pk"), size=Sum("file_size"))
        if (used["count"] >= settings.HADER_PATIENT_RECORD_MAX_COUNT or
                (used["size"] or 0) + upload.size > settings.HADER_PATIENT_RECORD_MAX_BYTES):
            raise RecordQuotaExceeded()
        from django.utils.timezone import localdate
        row = Record(patient=request.user, title=form.validated_data["title"], file_name=upload.name,
                     file_size=upload.size, mime_type=validate_upload(upload),
                     record_date=form.validated_data.get("record_date") or localdate())
        key = f"{row.patient_id}/{row.pk}"
        # The validator caps records at 10 MiB. A single PUT avoids starting
        # a managed transfer and process-local executor for every request.
        try:
            storage().put_object(Bucket=settings.S3_BUCKET, Key=key, Body=upload, ContentLength=row.file_size)
        except (BotoCoreError, ClientError) as exc:
            raise RecordStorageUnavailable() from exc
        # Immutable object first. An interrupted insert can leave an unreferenced object,
        # never a published row pointing to a partial upload.
        row.save(force_insert=True)
        return Response(RecordForm(row).data, status=201)


def clinical_booking_cutoff():
    from django.utils.timezone import now
    return now() - timedelta(days=settings.HADER_CLINICAL_RECORD_ACCESS_DAYS)


def clinical_booking_current(appointment):
    # Scheduling changes must never extend authorization granted by the original booking.
    return appointment.created_at is not None and appointment.created_at >= clinical_booking_cutoff()


def clinical_owner(request, patient_id):
    if request.user.role not in ("doctor", "center_doctor") or not Appointment.objects.filter(
            clinic__doctor=request.user, patient_id=patient_id, created_at__gte=clinical_booking_cutoff(),
            status__in=["pending","confirmed","completed"]).exists():
        raise NotFound()
    return patient_id


class ClinicalRecords(APIView):
    def get(self, request, patient_id):
        owner = clinical_owner(request, patient_id)
        pages = RecordPages()
        records = pages.paginate_queryset(Record.objects.filter(patient_id=owner), request)
        history = History.objects.filter(patient_id=owner).first()
        result = pages.get_paginated_response(RecordForm(records, many=True).data)
        result.data["history"] = HistoryForm(history).data if history else None
        return result


class Download(APIView):

    def get(self, request, pk, patient_id=None):
        owner = clinical_owner(request, patient_id) if patient_id else request.user.pk
        row = Record.objects.filter(patient_id=owner, pk=pk).first()
        if row is None:
            raise NotFound()
        obj = storage().get_object(Bucket=settings.S3_BUCKET, Key=f"{row.patient_id}/{pk}")
        result = FileResponse(obj["Body"], as_attachment=True, filename=row.file_name or str(pk),
                              content_type="application/octet-stream")
        result.block_size = 64 * 1024
        result["Content-Length"] = obj["ContentLength"]
        return result
