import re
from functools import lru_cache
import boto3
from django.conf import settings
from django.contrib.auth import authenticate, login, logout
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from django.http import FileResponse
from django.middleware.csrf import get_token
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect
from rest_framework import serializers
from rest_framework.exceptions import AuthenticationFailed, NotFound
from rest_framework.parsers import MultiPartParser
from rest_framework.permissions import AllowAny, BasePermission
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.pagination import CursorPagination
from .models import Account, History, Record


class Registration(serializers.Serializer):
    phone = serializers.RegexField(r"^(?:07[0-9]{9}|\+9647[0-9]{9})$")
    password = serializers.CharField(trim_whitespace=False, max_length=128)
    full_name = serializers.CharField(max_length=150)
    governorate = serializers.CharField(max_length=80)
    age = serializers.IntegerField(min_value=0, max_value=125)


def identifier(value):
    return "+964" + value[1:] if re.fullmatch(r"07[0-9]{9}", value) else value


class Session(APIView):
    permission_classes = [AllowAny]

    def get(self, request):
        return Response({"csrfToken": get_token(request), "role":
                         request.user.role if request.user.is_authenticated else None})

    @method_decorator(csrf_protect)
    def post(self, request):
        name, password = request.data.get("identifier"), request.data.get("password")
        if not isinstance(name, str) or not isinstance(password, str) or len(password) > 128:
            raise AuthenticationFailed()
        account = authenticate(request, username=identifier(name), password=password)
        if account is None:
            raise AuthenticationFailed()
        login(request, account)
        return Response({"role": account.role, "csrfToken": get_token(request)})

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
    title = serializers.CharField(max_length=160)
    file = serializers.FileField(write_only=True)
    id = serializers.UUIDField(read_only=True)
    created_at = serializers.DateTimeField(read_only=True)

    def validate_file(self, value):
        if value.size > 8 * 1024 * 1024:
            raise serializers.ValidationError("Maximum size is 8 MiB.")
        return value


class RecordPages(CursorPagination):
    page_size = 50
    ordering = ("-created_at", "-id")


class PatientRecords(APIView):
    parser_classes = [MultiPartParser]
    permission_classes = [PatientOnly]

    def get(self, request):
        pages = RecordPages()
        rows = pages.paginate_queryset(Record.objects.filter(patient=request.user), request)
        return pages.get_paginated_response(RecordForm(rows, many=True).data)

    def post(self, request):
        form = RecordForm(data=request.data)
        form.is_valid(raise_exception=True)
        row = Record(patient=request.user, title=form.validated_data["title"])
        key = f"{row.patient_id}/{row.pk}"
        storage().upload_fileobj(form.validated_data["file"], settings.S3_BUCKET, key)
        # Immutable object first. An interrupted insert can leave an unreferenced object,
        # never a published row pointing to a partial upload.
        row.save(force_insert=True)
        return Response(RecordForm(row).data, status=201)


class Download(APIView):
    permission_classes = [PatientOnly]

    def get(self, request, pk):
        row = Record.objects.filter(patient=request.user, pk=pk).first()
        if row is None:
            raise NotFound()
        obj = storage().get_object(Bucket=settings.S3_BUCKET, Key=f"{row.patient_id}/{pk}")
        result = FileResponse(obj["Body"], as_attachment=True, filename=str(pk),
                              content_type="application/octet-stream")
        result["Content-Length"] = obj["ContentLength"]
        return result
