"""Hospital-owned dispatch requests. A saved request is not a dispatch confirmation."""
from datetime import timedelta
from django import forms
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.http import HttpResponseForbidden
from django.shortcuts import redirect, get_object_or_404
from django.utils import timezone
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_http_methods
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView
from .admin_accounts_portal import admin_template
from .care_common import lock_active_patient, one, read, require
from .models import Account, AmbulanceRequest, HospitalProfile, Notice
from .push import enqueue


def available():
    return HospitalProfile.objects.filter(approved=True, account__is_active=True,
        account__role="hospital", account__archived_at__isnull=True)


class RequestForm(serializers.Serializer):
    hospital = serializers.UUIDField()
    name = serializers.CharField(min_length=2, max_length=150)
    latitude = serializers.DecimalField(max_digits=9, decimal_places=6, min_value=-90, max_value=90)
    longitude = serializers.DecimalField(max_digits=9, decimal_places=6, min_value=-180, max_value=180)
    consent = serializers.JSONField()

    def validate_consent(self, value):
        if value is not True:
            raise serializers.ValidationError("الموافقة على مشاركة الموقع مطلوبة.")
        return value


class Hospitals(APIView):
    def get(self, request):
        require(request, "patient")
        return Response(list(available().filter(account__governorate=request.user.governorate)
            .order_by("account_id").values("account_id", "account__full_name")[:100]),
            headers={"Cache-Control": "private, no-store"})


def recent():
    return AmbulanceRequest.objects.filter(created_at__gte=timezone.now()-timedelta(hours=24))


class Requests(APIView):
    def get(self, request):
        require(request, "hospital")
        hospital = one(available(), account=request.user)
        rows = recent().filter(hospital=hospital, status__in=("pending", "acknowledged")).order_by("-created_at")
        return Response(list(rows.values("id", "name", "latitude", "longitude", "status", "created_at")[:100]),
                        headers={"Cache-Control": "private, no-store"})

    @transaction.atomic
    def post(self, request):
        require(request, "patient")
        data = read(RequestForm, request)
        lock_active_patient(request)
        hospital = one(available().select_for_update(), pk=data["hospital"],
                       account__governorate=request.user.governorate)
        row = recent().filter(patient=request.user, hospital=hospital, status__in=("pending", "acknowledged")).first()
        if row is None:
            row = AmbulanceRequest.objects.create(hospital=hospital, patient=request.user,
                name=data["name"], latitude=data["latitude"], longitude=data["longitude"])
            enqueue(Notice.objects.create(recipient=hospital.account, title="طلب إسعاف جديد",
                body="افتح حاضر برو للاطلاع على الطلب."))
        return Response({"id": row.pk, "phone": hospital.ambulance_phone, "status": row.status},
                        status=201, headers={"Cache-Control": "private, no-store"})


class Decision(APIView):
    @transaction.atomic
    def post(self, request, pk):
        require(request, "hospital")
        hospital = one(available(), account=request.user)
        row = one(recent().select_for_update(), pk=pk, hospital=hospital)
        action = request.data.get("action")
        if action == "acknowledged" and row.status == "pending":
            row.status = action
            row.save(update_fields=["status"])
        elif action == "completed" and row.status == "acknowledged":
            row.status = action
            row.name = ""
            row.latitude = row.longitude = None
            row.save(update_fields=["status", "name", "latitude", "longitude"])
        else:
            return Response(status=409)
        return Response(status=204)


class HospitalForm(forms.Form):
    name = forms.CharField(label="اسم المستشفى", min_length=2, max_length=150)
    email = forms.EmailField(label="البريد الإلكتروني", max_length=150)
    password = forms.CharField(label="كلمة المرور", min_length=10, max_length=128, widget=forms.PasswordInput)
    governorate = forms.CharField(label="المحافظة", max_length=80)
    phone = forms.RegexField(
        r"\A\+?[0-9]{1,15}\Z", max_length=16, label="رقم الإسعاف",
        widget=forms.TextInput(attrs={"type": "tel", "inputmode": "tel"}),
        help_text="رقم قصير أو محلي أو دولي (حتى 15 رقماً، مع + اختيارية).",
        error_messages={"invalid": "أدخل رقم إسعاف صالحاً بالأرقام فقط، مع + اختيارية في البداية."},
    )


@never_cache
@csrf_protect
@require_http_methods(["GET", "POST"])
def console(request):
    if not request.user.is_authenticated or not request.user.is_active or request.user.role != "admin":
        return HttpResponseForbidden()
    form = HospitalForm()
    if request.method == "POST":
        action = request.POST.get("action")
        if action == "create":
            form = HospitalForm(request.POST)
            if form.is_valid():
                data = form.cleaned_data
                email = data["email"].lower()
                account = Account(username=email, email=email, full_name=data["name"],
                                  governorate=data["governorate"], role="hospital", is_active=False)
                try:
                    validate_password(data["password"], account)
                    account.set_password(data["password"])
                    with transaction.atomic():
                        account.save(force_insert=True)
                        HospitalProfile.objects.create(account=account, ambulance_phone=data["phone"])
                    return redirect("portal-hospitals")
                except ValidationError as exc:
                    form.add_error("password", exc)
                except IntegrityError:
                    form.add_error("email", "البريد مستخدم بالفعل.")
        elif action in ("approve", "suspend"):
            with transaction.atomic():
                hospital = get_object_or_404(HospitalProfile.objects.select_for_update(),
                    pk=request.POST.get("hospital"), account__role="hospital", account__archived_at__isnull=True)
                approved = action == "approve"
                if approved and request.POST.get("verified") != "yes":
                    return HttpResponseForbidden()
                hospital.approved = approved
                hospital.save(update_fields=["approved"])
                hospital.account.set_portal_access(approved)
            return redirect("portal-hospitals")
        else:
            return HttpResponseForbidden()
    return admin_template(request, "hospital_admin.html", form=form,
        hospitals=HospitalProfile.objects.select_related("account").order_by("account__full_name")[:100])
