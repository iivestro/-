from django.conf import settings
from uuid import uuid4

from django import forms
from django.core.validators import URLValidator
from django.core.paginator import Paginator
from django.db import transaction
from django.db.models import Q
from django.http import Http404, HttpResponseForbidden
from django.shortcuts import get_object_or_404, redirect, render
from django.urls import reverse
from .retired_services import archive_emergency_enabled
from .chat_images import Upload
from .medical_files import MedicalScannerUnavailable
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_http_methods, require_POST

from .account_access import AccountAccess, MANAGED_ROLES
from .directory import Phones
from .models import Account, CenterPortrait, CenterProfile, Clinic, Practice, Specialty
from .operations import Activate, CreateProfessional, Invite, Subscriptions
from .portal_features import ROLE_LABELS
from .portal_pages import api_call


INVITABLE = ("doctor", "center_doctor", "medical_center", "emergency_doctor")
EDITABLE_PROFILES = ("patient", "doctor", "center_doctor")


def admin_template(request, template, status=200, **context):
    response = render(request, template, context, status=status)
    response["Content-Security-Policy"] = (
        "default-src 'none'; script-src 'none'; img-src 'self'; style-src 'self'; "
        "form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
    )
    response["X-Frame-Options"] = "DENY"
    response["Referrer-Policy"] = "same-origin"
    return response


def payload(request, keys):
    return {key: value for key in keys if (value := request.POST.get(key))}


@never_cache
@csrf_protect
@require_http_methods(["GET", "POST"])
def accounts(request):
    if not request.user.is_authenticated or request.user.role != "admin":
        return HttpResponseForbidden()
    status = 200
    direct = settings.HADER_MOBILE_ADMIN_ONLY
    allowed_roles = tuple(role for role in INVITABLE if archive_emergency_enabled() or role != "emergency_doctor")
    error = request.session.pop("portal_access_error", "")
    if request.method == "POST":
        data = payload(request, ("email", "role", "full_name", "governorate", "center", "daily_limit"))
        if direct:
            data["password"] = request.POST.get("password", "")
        if data.get("role") not in allowed_roles or (direct and data["password"] != request.POST.get("confirmation")):
            status = 400
        else:
            status = api_call(request, CreateProfessional if direct else Invite, "POST", data).status_code
        if status in (200, 201):
            request.session["portal_invitation_sent"] = True
            return redirect("portal-accounts")
        error = {
            400: "تحقق من بيانات الحساب وكلمة المرور والمركز المرتبط." if direct else "تحقق من بيانات الدعوة والمركز المرتبط.",
            404: "المركز المحدد غير موجود.",
            409: "يوجد حساب فعّال أو حساب بدور مختلف على هذا العنوان.",
            429: "طلبات كثيرة. حاول مجدداً بعد دقيقة.",
        }.get(status, "تعذر إنشاء الحساب." if direct else "تعذر إرسال الدعوة.")
    q = request.GET.get("q", "").strip()[:150]
    role = request.GET.get("role", "")
    rows = Account.objects.select_related("membership").order_by("full_name", "pk")
    if not archive_emergency_enabled():
        rows = rows.exclude(role="emergency_doctor")
    if q:
        search = Q(full_name__icontains=q) | Q(username__icontains=q) | Q(governorate__icontains=q)
        if q.startswith("07") and q.isascii() and q.isdigit():
            search |= Q(role="patient", username__startswith="+964" + q[1:])
        rows = rows.filter(search)
    if role in ROLE_LABELS:
        rows = rows.filter(role=role)
    page = Paginator(rows, 40).get_page(request.GET.get("page"))
    for account in page.object_list:
        account.portal_role_label = ROLE_LABELS[account.role]
        account.may_edit_profile = account.role in EDITABLE_PROFILES
        account.may_edit_membership = account.role not in ("admin", "patient")
        account.may_toggle_access = account.role in MANAGED_ROLES and account.has_usable_password()
    return admin_template(request, "admin_accounts.html", status=status, page=page, query=q, role=role,
                          roles=[(key, label) for key, label in ROLE_LABELS.items() if archive_emergency_enabled() or key != "emergency_doctor"],
                          invited=request.session.pop("portal_invitation_sent", False), direct=direct,
                          invite_roles=[(role, ROLE_LABELS[role]) for role in allowed_roles], error=error)


@never_cache
@csrf_protect
@require_http_methods(["GET", "POST"])
def patient_phone(request, account_id):
    if not request.user.is_authenticated or request.user.role != "admin":
        return HttpResponseForbidden()
    patient = get_object_or_404(Account, pk=account_id, role="patient")
    status = 200
    error = ""
    if request.method == "POST":
        phone = request.POST.get("phone", "").strip()
        status = api_call(request, Phones, "PUT", {"phone": phone}, pk=account_id).status_code
        if status == 204:
            request.session["portal_phone_updated"] = str(account_id)
            return redirect("portal-patient-phone", account_id=account_id)
        error = {
            400: "اكتب رقم هاتف عراقي صالحاً.",
            409: "هذا الرقم مرتبط بحساب آخر.",
            429: "طلبات كثيرة. حاول مجدداً بعد دقيقة.",
        }.get(status, "تعذر حفظ رقم الهاتف.")
    else:
        detail = api_call(request, Phones, "GET", pk=account_id)
        status = detail.status_code
        phone = detail.data.get("phone") if status == 200 else ""
        if status != 200:
            error = "تعذر تحميل رقم الهاتف."
    updated = request.session.pop("portal_phone_updated", None) == str(account_id)
    return admin_template(request, "admin_patient_phone.html", status=status, patient=patient,
                          phone=phone, updated=updated, error=error)


class AccountProfileForm(forms.Form):
    full_name = forms.CharField(label="الاسم الكامل", max_length=150)
    age = forms.IntegerField(label="العمر", min_value=1, max_value=120, required=False)
    governorate = forms.CharField(label="المحافظة", max_length=80, required=False)

    def __init__(self, *args, patient=False, **kwargs):
        super().__init__(*args, **kwargs)
        if not patient:
            self.fields.pop("age")
            self.fields.pop("governorate")


@never_cache
@csrf_protect
@require_http_methods(["GET", "POST"])
@transaction.atomic
def account_profile(request, account_id):
    if not request.user.is_authenticated or request.user.role != "admin":
        return HttpResponseForbidden()
    accounts = Account.objects.filter(role__in=EDITABLE_PROFILES)
    if request.method == "POST":
        accounts = accounts.select_for_update()
    account = get_object_or_404(accounts, pk=account_id)
    form = AccountProfileForm(
        request.POST if request.method == "POST" else None,
        patient=account.role == "patient",
        initial={"full_name": account.full_name, "age": account.age, "governorate": account.governorate},
    )
    status = 200
    if request.method == "POST":
        # Explicit form fields only: no role, approval, credentials or membership edits.
        if form.is_valid():
            for key, value in form.cleaned_data.items():
                setattr(account, key, value)
            account.save(update_fields=list(form.cleaned_data))
            request.session["portal_profile_updated"] = str(account.pk)
            return redirect("portal-account-profile", account_id=account.pk)
        status = 400
    return admin_template(request, "admin_account_profile.html", status=status, account=account,
                          form=form, updated=request.session.pop("portal_profile_updated", None) == str(account.pk))


class CenterProfileForm(forms.Form):
    name = forms.CharField(label="اسم المركز في الدليل", max_length=180)
    city = forms.CharField(label="المدينة", max_length=120, required=False)
    address = forms.CharField(label="العنوان", max_length=500, required=False, widget=forms.Textarea(attrs={"rows": 3}))
    maps_url = forms.URLField(
        label="رابط الموقع على الخريطة", max_length=2048, required=False, assume_scheme="https",
        validators=[URLValidator(schemes=["https"])],
    )


@never_cache
@csrf_protect
@require_http_methods(["GET", "POST"])
@transaction.atomic
def center_profile(request, account_id):
    if not request.user.is_authenticated or request.user.role != "admin":
        return HttpResponseForbidden()
    accounts = Account.objects
    if request.method == "POST":
        accounts = accounts.select_for_update()
    center = get_object_or_404(accounts, pk=account_id, role="medical_center")
    profile = CenterProfile.objects.filter(account=center).first()
    initial = {key: getattr(profile, key) for key in CenterProfileForm.base_fields} if profile else {"name": center.full_name}
    photo_action = request.POST.get("photo_action") if request.method == "POST" else None
    form = CenterProfileForm(request.POST if request.method == "POST" and photo_action is None else None,
                             initial=initial)
    status = 200
    photo_error = ""
    if photo_action is not None:
        if profile is None or photo_action not in ("save", "delete"):
            return HttpResponseForbidden()
        if photo_action == "save":
            upload = Upload(data=request.FILES)
            try:
                valid = upload.is_valid()
            except MedicalScannerUnavailable:
                valid = False
                photo_error = "خدمة فحص الصور غير متاحة حالياً. حاول مجدداً."
                status = 503
            if valid:
                mime, content = upload.validated_data["image"]
                CenterPortrait.objects.update_or_create(center=profile, defaults={"mime": mime, "content": content})
                profile.image_url = reverse("center-portrait", args=[profile.pk]) + f"?v={uuid4().hex}"
            elif not photo_error:
                photo_error = "اختر صورة JPG أو PNG أو WebP صالحة لا تتجاوز 5 ميغابايت."
                status = 400
        else:
            CenterPortrait.objects.filter(center=profile).delete()
            profile.image_url = ""
        if not photo_error:
            profile.save(update_fields=["image_url"])
            return redirect("portal-center-profile", account_id=account_id)
    elif request.method == "POST":
        if form.is_valid():
            CenterProfile.objects.update_or_create(account=center, defaults=form.cleaned_data)
            request.session["portal_center_updated"] = str(account_id)
            return redirect("portal-center-profile", account_id=account_id)
        status = 400
    updated = request.session.pop("portal_center_updated", None) == str(account_id)
    return admin_template(request, "admin_center_profile.html", status=status, center=center,
                          form=form, updated=updated, photo_error=photo_error,
                          photo_ready=profile is not None,
                          has_photo=profile is not None and CenterPortrait.objects.filter(pk=profile.pk).exists())


class SpecialtyChoice(forms.ModelChoiceField):
    def label_from_instance(self, specialty):
        return specialty.name_ar


class ClinicProfileForm(forms.ModelForm):
    consultation_fee = forms.DecimalField(label="أجور الاستشارة", min_value=0, max_digits=14,
                                          decimal_places=2, required=False)
    specialty = SpecialtyChoice(
        label="التخصص", queryset=Specialty.objects.filter(is_active=True).order_by("name_ar"), required=False,
    )

    class Meta:
        model = Clinic
        fields = ("specialty", "specialty_name", "qualification", "bio", "experience_years", "consultation_fee")
        labels = {"specialty_name": "اسم التخصص عند عدم اختياره من القائمة", "qualification": "المؤهل",
                  "bio": "النبذة", "experience_years": "سنوات الخبرة", "consultation_fee": "أجور الاستشارة"}

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        if self.instance.specialty_id:
            self.fields["specialty"].queryset = Specialty.objects.filter(
                Q(is_active=True) | Q(pk=self.instance.specialty_id),
            ).order_by("name_ar")


class PracticeForm(CenterProfileForm):
    name = forms.CharField(label="اسم العيادة", max_length=180, required=False)
    phone = forms.RegexField(r"^\+?[0-9][0-9 ()-]{5,29}[0-9]$", label="رقم العيادة العام", required=False)

    def clean(self):
        values = super().clean()
        if any(values.get(field) for field in ("address", "city", "maps_url", "phone")) and not values.get("name"):
            self.add_error("name", "أدخل اسم العيادة لحفظ بياناتها.")
        return values


@never_cache
@csrf_protect
@require_http_methods(["GET", "POST"])
@transaction.atomic
def clinic_profile(request, account_id):
    if not request.user.is_authenticated or request.user.role != "admin":
        return HttpResponseForbidden()
    clinics = Clinic.objects.select_related("doctor", "practice").filter(doctor__role__in=("doctor", "center_doctor"))
    if request.method == "POST":
        clinics = clinics.select_for_update(of=("self",))
    clinic = get_object_or_404(clinics, pk=account_id)
    data = request.POST if request.method == "POST" else None
    form = ClinicProfileForm(data, instance=clinic)
    practice = clinic.practice
    initial = {key: getattr(practice, key) for key in PracticeForm.base_fields} if practice else {}
    location = PracticeForm(data, initial=initial)
    if request.method == "POST" and all((form.is_valid(), location.is_valid())):
        if location.cleaned_data["name"]:
            if not practice or any(getattr(practice, key) != value for key, value in location.cleaned_data.items()):
                if not practice or Clinic.objects.filter(practice=practice).exclude(pk=clinic.pk).exists():
                    legacy = {"latitude": practice.latitude, "longitude": practice.longitude,
                              "is_active": practice.is_active} if practice else {}
                    clinic.practice = Practice.objects.create(**legacy, **location.cleaned_data)
                else:
                    Practice.objects.filter(pk=practice.pk).update(**location.cleaned_data)
        else:
            clinic.practice = None
        form.save()
        request.session["portal_clinic_updated"] = str(account_id)
        return redirect("portal-clinic-profile", account_id=account_id)
    updated = request.session.pop("portal_clinic_updated", None) == str(account_id)
    return admin_template(request, "admin_clinic_profile.html", status=400 if data is not None else 200,
                          clinic=clinic, form=form, location=location, updated=updated)


class SpecialtyForm(forms.ModelForm):
    class Meta:
        model = Specialty
        fields = ("name_ar", "name_en", "is_active")
        labels = {"name_ar": "اسم التخصص بالعربية", "name_en": "اسم التخصص بالإنجليزية", "is_active": "متاح للاختيار"}


@never_cache
@csrf_protect
@require_http_methods(["GET", "POST"])
@transaction.atomic
def specialties(request, specialty_id=None):
    if not request.user.is_authenticated or request.user.role != "admin":
        return HttpResponseForbidden()
    specialty = None
    if specialty_id is not None:
        rows = Specialty.objects.select_for_update() if request.method == "POST" else Specialty.objects.all()
        specialty = get_object_or_404(rows, pk=specialty_id)
    data = request.POST if request.method == "POST" else None
    form = SpecialtyForm(data, instance=specialty)
    if data is not None and form.is_valid():
        specialty = form.save()
        request.session["portal_specialty_updated"] = str(specialty.pk)
        return redirect("portal-specialty", specialty_id=specialty.pk)
    rows = Specialty.objects.order_by("name_ar", "pk")
    page = Paginator(rows, 40).get_page(request.GET.get("page"))
    updated = specialty is not None and request.session.pop("portal_specialty_updated", None) == str(specialty.pk)
    return admin_template(request, "admin_specialties.html", status=400 if data is not None else 200,
                          form=form, specialty=specialty, page=page, updated=updated)


@never_cache
@csrf_protect
@require_POST
def access(request, account_id):
    if not request.user.is_authenticated or request.user.role != "admin":
        return HttpResponseForbidden()
    state = request.POST.get("approved")
    if state not in ("yes", "no"):
        request.session["portal_access_error"] = "حالة الحساب غير صالحة."
    elif api_call(request, AccountAccess, "PUT", {"approved":state == "yes"}, pk=account_id).status_code != 204:
        request.session["portal_access_error"] = "تعذر تعديل حالة الحساب."
    return redirect("portal-accounts")


@never_cache
@csrf_protect
@require_http_methods(["GET", "POST"])
def membership(request, account_id):
    if not request.user.is_authenticated or request.user.role != "admin":
        return HttpResponseForbidden()
    account = Account.objects.select_related("membership").exclude(role__in=("admin", "patient")).filter(
        pk=account_id).first()
    if account is None:
        raise Http404
    status = 200
    error = ""
    if request.method == "POST":
        status = api_call(request, Subscriptions, "PUT", payload(request, ("starts", "ends")), pk=account_id).status_code
        if status == 204:
            return redirect("portal-accounts")
        error = "تعذر حفظ الاشتراك. تحقق من تاريخ البداية والنهاية."
    return admin_template(request, "admin_membership.html", status=status, account=account, error=error)


@never_cache
@csrf_protect
@require_http_methods(["GET", "POST"])
def activate(request):
    if request.user.is_authenticated:
        return redirect("portal-start")
    status = 200
    error = ""
    if request.method == "POST":
        data = payload(request, ("account_id", "token", "password"))
        if not data.get("password") or data["password"] != request.POST.get("confirmation"):
            status = 400
            error = "أدخل كلمة المرور وتأكد من تطابقها."
        else:
            status = api_call(request, Activate, "POST", data).status_code
            if status == 204:
                if settings.HADER_MOBILE_ADMIN_ONLY:
                    from .portal_pages import screen
                    return screen(request, template="mobile_activation_complete.html",
                                  message="تم تفعيل حسابك. سجّل الدخول من تطبيق حاضر برو.")
                return redirect("portal-start")
            error = "تعذر تفعيل الدعوة. تحقق من الرمز ومعرّف الحساب وقوة كلمة المرور."
    return admin_template(request, "activate_account.html", status=status,
                          account_id=(request.POST.get("account_id") or request.GET.get("account", ""))[:36], error=error)
