"""Complete server-rendered doctor onboarding with the existing account policy."""
from uuid import uuid4

from django import forms
from django.conf import settings
from django.core.validators import URLValidator
from django.db import transaction
from django.http import HttpResponseForbidden, Http404
from django.shortcuts import redirect
from django.urls import reverse
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_http_methods

from .admin_account_forms import SpecialtyChoice
from .admin_accounts_portal import admin_template
from .chat_images import Upload
from .medical_files import MedicalScannerUnavailable
from .models import Clinic, DoctorPortrait, Practice, ProviderLocation, Specialty
from .operations import CreateProfessional
from .portal_pages import api_call


class DoctorCreationForm(forms.Form):
    full_name = forms.CharField(label="اسم الطبيب الكامل", max_length=150)
    phone = forms.RegexField(r"^\+?[0-9][0-9 ()-]{5,29}[0-9]$", label="رقم العيادة العام")
    email = forms.EmailField(label="البريد الإلكتروني", max_length=150)
    governorate = forms.CharField(label="المحافظة", max_length=80)
    password = forms.CharField(label="كلمة المرور الأولية", min_length=10, max_length=128,
                               strip=False, widget=forms.PasswordInput)
    confirmation = forms.CharField(label="تأكيد كلمة المرور", strip=False, max_length=128,
                                   widget=forms.PasswordInput)
    specialty = SpecialtyChoice(label="التخصص", queryset=Specialty.objects.filter(is_active=True).order_by("name_ar"))
    clinic_name = forms.CharField(label="اسم العيادة", max_length=180)
    clinic_address = forms.CharField(label="عنوان العيادة بالتفصيل", max_length=500)
    maps_url = forms.URLField(label="موقع العيادة على الخريطة", max_length=2048, assume_scheme="https",
                               validators=[URLValidator(schemes=["https"])])
    latitude = forms.FloatField(label="خط العرض", min_value=-90, max_value=90, required=False)
    longitude = forms.FloatField(label="خط الطول", min_value=-180, max_value=180, required=False)
    qualification = forms.CharField(label="المؤهل العلمي", max_length=500, required=False)
    experience_years = forms.IntegerField(label="سنوات الخبرة", min_value=0, max_value=70, required=False)
    consultation_fee = forms.DecimalField(label="أجرة الكشف", min_value=0, max_digits=14,
                                           decimal_places=2, required=False)
    daily_limit = forms.IntegerField(label="السعة اليومية للطبيب", min_value=1, max_value=1000, initial=30)
    bio = forms.CharField(label="نبذة عن الطبيب", max_length=4000, required=False, widget=forms.Textarea)
    photo = forms.FileField(label="صورة الطبيب (اختياري)", required=False,
                            widget=forms.ClearableFileInput(attrs={"accept": "image/jpeg,image/png,image/webp"}))

    def clean(self):
        values = super().clean()
        if values.get("password") != values.get("confirmation"):
            self.add_error("confirmation", "كلمتا المرور غير متطابقتين.")
        if (values.get("latitude") is None) != (values.get("longitude") is None):
            self.add_error("longitude", "أدخل الإحداثيين معاً.")
        return values


@never_cache
@csrf_protect
@require_http_methods(["GET", "POST"])
def create_doctor(request):
    if not request.user.is_authenticated or request.user.role != "admin":
        return HttpResponseForbidden()
    if not settings.HADER_MOBILE_ADMIN_ONLY:
        raise Http404
    post = request.method == "POST"
    form = DoctorCreationForm(request.POST if post else None, request.FILES if post else None)
    status = 400 if post else 200
    if post and form.is_valid():
        data = form.cleaned_data
        portrait = None
        if data["photo"]:
            upload = Upload(data={"image": data["photo"]})
            try:
                if upload.is_valid():
                    portrait = upload.validated_data["image"]
                else:
                    form.add_error("photo", "اختر صورة JPG أو PNG أو WebP صالحة لا تتجاوز 5 ميغابايت.")
            except MedicalScannerUnavailable:
                form.add_error("photo", "خدمة فحص الصور غير متاحة حالياً. حاول مجدداً.")
                status = 503
        if not form.errors:
            with transaction.atomic():
                account = api_call(request, CreateProfessional, "POST", {
                    "email": data["email"], "role": "doctor", "full_name": data["full_name"],
                    "governorate": data["governorate"], "password": data["password"],
                    "daily_limit": data["daily_limit"],
                }, forward_files=False)
                if account.status_code in (200, 201):
                    clinic = Clinic.objects.select_for_update().get(pk=account.data["id"])
                    # Do not overwrite an existing clinic belonging to a pending invitation.
                    if account.status_code == 200:
                        transaction.set_rollback(True)
                        form.add_error("email", "يوجد حساب سابق. استخدم إدارة الأطباء لإكمال بياناته.")
                    else:
                        clinic.practice = Practice.objects.create(
                            name=data["clinic_name"], address=data["clinic_address"], city=data["governorate"],
                            phone=data["phone"], maps_url=data["maps_url"], latitude=data["latitude"],
                            longitude=data["longitude"],
                        )
                        for field in ("specialty", "qualification", "experience_years", "consultation_fee", "bio"):
                            setattr(clinic, field, data[field])
                        if portrait is not None:
                            mime, content = portrait
                            DoctorPortrait.objects.create(clinic=clinic, mime=mime, content=content)
                            clinic.photo_url = reverse("doctor-portrait", args=[clinic.pk]) + f"?v={uuid4().hex}"
                        clinic.save()
                        if data["latitude"] is not None:
                            ProviderLocation.objects.create(account_id=clinic.pk, latitude=data["latitude"],
                                                            longitude=data["longitude"])
                        return redirect(reverse("portal-accounts", query={"role": "doctor"}))
                else:
                    status = account.status_code
                    form.add_error(None, "تعذر إنشاء الحساب. تحقق من كلمة المرور والبريد الإلكتروني.")
    return admin_template(request, "admin_create_doctor.html", status=status, form=form)
