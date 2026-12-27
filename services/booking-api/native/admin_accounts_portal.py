from django.conf import settings
from uuid import uuid4

from django.core.paginator import Paginator
from django.db import transaction
from django.db.models import Exists, OuterRef, Q
from django.http import Http404, HttpResponseForbidden
from django.shortcuts import get_object_or_404, redirect, render
from django.urls import reverse
from django.utils.timezone import localdate
from .chat_images import Upload
from .admin_permissions import navigation, scopes_for
from .subscription_display import subscription_display
from .medical_files import MedicalScannerUnavailable
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_http_methods, require_POST

from .account_access import AccountAccess, MANAGED_ROLES
from .admin_account_forms import (
    AccountProfileForm, CenterProfileForm, ClinicProfileForm, PracticeForm,
)
from .directory import Phones
from .models import Account, CenterPortrait, CenterProfile, Clinic, DoctorPortrait, Practice, ProviderLocation
from .operations import Activate, CreateProfessional, Invite, Subscriptions
from .portal_features import ROLE_LABELS
from .portal_pages import api_call


INVITABLE = ("doctor", "center_doctor", "medical_center")
ACCOUNT_TITLES = {
    "patient": "إدارة المراجعين", "doctor": "إدارة الأطباء",
    "medical_center": "إدارة المراكز الطبية", "center_doctor": "إدارة أطباء المراكز",
}
CREATE_TITLES = {
    "doctor": "إضافة طبيب", "medical_center": "إضافة مركز طبي",
    "center_doctor": "إضافة طبيب مركز",
}
EDITABLE_PROFILES = ("patient", "doctor", "center_doctor")


def admin_template(request, template, status=200, **context):
    context["admin_shell"] = (settings.HADER_MOBILE_ADMIN_ONLY and request.user.is_authenticated
                              and request.user.role == "admin")
    if context["admin_shell"]:
        context["admin_nav"] = navigation(scopes_for(request.user), request)
    response = render(request, template, context, status=status)
    response["Content-Security-Policy"] = (
        "default-src 'none'; script-src 'none'; img-src 'self'; style-src 'self'; "
        "form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
    )
    if template in ("admin_create_doctor.html", "admin_clinic_profile.html", "admin_center_profile.html"):
        response["Content-Security-Policy"] = (
            "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
            "img-src 'self' data: https://tiles.openfreemap.org; connect-src 'self' https://tiles.openfreemap.org; "
            "worker-src 'self' blob:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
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
    role = request.GET.get("role", "")
    if role not in ROLE_LABELS:
        role = ""
    allowed_roles = (role,) if role in INVITABLE else ()
    if direct and role == "doctor":
        allowed_roles = ()
    error = request.session.pop("portal_access_error", "")
    if request.method == "POST":
        photo_error = ""
        data = payload(request, ("email", "role", "full_name", "governorate", "center"))
        if direct:
            data["password"] = request.POST.get("password", "")
        specialty = request.POST.get("specialty_name","").strip()
        if role in ("doctor","center_doctor") and not 0 < len(specialty) <= 180:
            status = 400
        elif data.get("role") not in allowed_roles or (direct and data["password"] != request.POST.get("confirmation")):
            status = 400
        else:
            portrait = None
            if request.FILES:
                if role not in INVITABLE or set(request.FILES) != {"image"} or len(request.FILES.getlist("image")) != 1:
                    status, photo_error = 400, "اختر صورة واحدة لمقدم الخدمة."
                else:
                    upload = Upload(data=request.FILES)
                    try:
                        if upload.is_valid():
                            portrait = upload.validated_data["image"]
                        else:
                            status, photo_error = 400, "اختر صورة JPG أو PNG أو WebP صالحة لا تتجاوز 5 ميغابايت."
                    except MedicalScannerUnavailable:
                        status, photo_error = 503, "خدمة فحص الصور غير متاحة حالياً. حاول مجدداً."
            if not photo_error:
                with transaction.atomic():
                    result = api_call(request, CreateProfessional if direct else Invite, "POST", data, forward_files=False)
                    status = result.status_code
                    if status in (200, 201) and role in ("doctor", "center_doctor"):
                        clinics = Clinic.objects.select_for_update().filter(pk=result.data["id"], doctor__role=role)
                        clinic = clinics.filter(center_id=data.get("center")).first()
                        if clinic is None:
                            transaction.set_rollback(True)
                            status, photo_error = 409, "حساب الطبيب غير مرتبط بالمركز المحدد."
                        else:
                            clinic.specialty = None
                            clinic.specialty_name = specialty
                            clinic.save(update_fields=["specialty", "specialty_name"])
                            if portrait is not None:
                                if DoctorPortrait.objects.filter(pk=clinic.pk).exists():
                                    transaction.set_rollback(True)
                                    status, photo_error = 409, "للطبيب صورة موجودة. استخدم تعديل بيانات الطبيب لتغييرها."
                                else:
                                    mime, content = portrait
                                    DoctorPortrait.objects.create(clinic=clinic, mime=mime, content=content)
                                    clinic.photo_url = reverse("doctor-portrait", args=[clinic.pk]) + f"?v={uuid4().hex}"
                                    clinic.save(update_fields=["photo_url"])
                    if status in (200, 201) and role == "medical_center" and portrait is not None:
                        account = Account.objects.select_for_update().get(pk=result.data["id"], role="medical_center")
                        profile, _ = CenterProfile.objects.get_or_create(account=account, defaults={"name": account.full_name})
                        if CenterPortrait.objects.filter(pk=profile.pk).exists():
                            transaction.set_rollback(True)
                            status, photo_error = 409, "للمركز صورة موجودة. استخدم تعديل بيانات المركز لتغييرها."
                        else:
                            mime, content = portrait
                            CenterPortrait.objects.create(center=profile, mime=mime, content=content)
                            profile.image_url = reverse("center-portrait", args=[profile.pk]) + f"?v={uuid4().hex}"
                            profile.save(update_fields=["image_url"])
        if status in (200, 201):
            if direct and role == "medical_center":
                return redirect("portal-center-profile", account_id=result.data["id"])
            request.session["portal_invitation_sent"] = True
            return redirect(reverse("portal-accounts", query={"role": role}) if role else "portal-accounts")
        error = photo_error or {
            400: "تحقق من بيانات الحساب وكلمة المرور والمركز المرتبط." if direct else "تحقق من بيانات الدعوة والمركز المرتبط.",
            404: "المركز المحدد غير موجود.",
            409: "يوجد حساب فعّال أو حساب بدور مختلف على هذا العنوان.",
            429: "طلبات كثيرة. حاول مجدداً بعد دقيقة.",
        }.get(status, "تعذر إنشاء الحساب." if direct else "تعذر إرسال الدعوة.")
    q = request.GET.get("q", "").strip()[:150]
    rows = Account.objects.filter(archived_at__isnull=True).select_related("membership").order_by("full_name", "pk")
    rows = rows.exclude(role="emergency_doctor").select_related("clinic__practice", "clinic__specialty", "centerprofile").annotate(
        has_doctor_photo=Exists(DoctorPortrait.objects.filter(pk=OuterRef("pk"))),
        has_center_photo=Exists(CenterPortrait.objects.filter(pk=OuterRef("pk"))),
    )
    if q:
        search = Q(full_name__icontains=q) | Q(username__icontains=q) | Q(governorate__icontains=q)
        search |= Q(clinic__specialty_name__icontains=q) | Q(clinic__specialty__name_ar__icontains=q) | Q(doctortalkprovider__specialty__icontains=q)
        if q.startswith("07") and q.isascii() and q.isdigit():
            search |= Q(role="patient", username__startswith="+964" + q[1:])
        rows = rows.filter(search)
    if role in ROLE_LABELS:
        rows = rows.filter(role=role)
    page = Paginator(rows, 40).get_page(request.GET.get("page"))
    stats = None
    if role in ("doctor", "center_doctor"):
        today = localdate()
        active = rows.filter(is_active=True, membership__starts__lte=today, membership__ends__gte=today).count()
        stats = {"active": active, "other": page.paginator.count - active}
    for account in page.object_list:
        membership = getattr(account, "membership", None)
        account.subscription = subscription_display(membership.starts if membership else None, membership.ends if membership else None)
        account.may_archive = account.role in ("patient", "doctor", "center_doctor", "medical_center", "home_service_provider")
        account.portal_role_label = ROLE_LABELS.get(account.role, "بوابة المستشفى" if account.role == "hospital" else "حساب مقدم الخدمة")
        account.may_edit_profile = account.role in EDITABLE_PROFILES
        account.may_edit_membership = account.role not in ("admin", "patient")
        account.may_toggle_access = account.role in MANAGED_ROLES and account.has_usable_password()
    return admin_template(request, "admin_accounts.html", status=status, page=page, doctor_stats=stats, query=q, role=role,
                          section_title=ACCOUNT_TITLES.get(role, "إدارة الحسابات والاشتراكات"),
                          create_title=CREATE_TITLES.get(role, ""), scoped=role in ACCOUNT_TITLES,
                          roles=[(key, label) for key, label in ROLE_LABELS.items()],
                          invited=request.session.pop("portal_invitation_sent", False), archive_notice=request.session.pop("provider_archive_notice", ""), direct=direct,
                          centers=Account.objects.filter(role="medical_center", archived_at__isnull=True).select_related("centerprofile").order_by("full_name") if role=="center_doctor" else (), selected_center=request.GET.get("center",""), invite_roles=[(role, ROLE_LABELS[role]) for role in allowed_roles], error=error)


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


@never_cache
@csrf_protect
@require_http_methods(["GET", "POST"])
@transaction.atomic
def account_profile(request, account_id):
    if not request.user.is_authenticated or request.user.role != "admin":
        return HttpResponseForbidden()
    accounts = Account.objects.filter(role__in=EDITABLE_PROFILES, archived_at__isnull=True)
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


@never_cache
@csrf_protect
@require_http_methods(["GET", "POST"])
@transaction.atomic
def center_profile(request, account_id):
    if not request.user.is_authenticated or request.user.role != "admin":
        return HttpResponseForbidden()
    accounts = Account.objects.filter(archived_at__isnull=True)
    if request.method == "POST":
        accounts = accounts.select_for_update()
    center = get_object_or_404(accounts, pk=account_id, role="medical_center")
    profile = CenterProfile.objects.filter(account=center).first()
    initial = {key: getattr(profile, key) for key in ("name", "city", "address", "maps_url")} if profile else {"name": center.full_name}
    point = getattr(center, "providerlocation", None)
    if point:
        initial.update(latitude=point.latitude, longitude=point.longitude)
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
            values = {key: form.cleaned_data[key] for key in ("name", "city", "address", "maps_url")}
            CenterProfile.objects.update_or_create(account=center, defaults=values)
            if form.cleaned_data.get("latitude") is not None and form.cleaned_data.get("longitude") is not None:
                ProviderLocation.objects.update_or_create(account=center, defaults={
                    "latitude": form.cleaned_data["latitude"], "longitude": form.cleaned_data["longitude"],
                })
            request.session["portal_center_updated"] = str(account_id)
            return redirect("portal-center-profile", account_id=account_id)
        status = 400
    updated = request.session.pop("portal_center_updated", None) == str(account_id)
    return admin_template(request, "admin_center_profile.html", status=status, center=center,
                          form=form, updated=updated, photo_error=photo_error,
                          photo_ready=profile is not None,
                          has_photo=profile is not None and CenterPortrait.objects.filter(pk=profile.pk).exists())


@never_cache
@csrf_protect
@require_http_methods(["GET", "POST"])
@transaction.atomic
def clinic_profile(request, account_id):
    if not request.user.is_authenticated or request.user.role != "admin":
        return HttpResponseForbidden()
    clinics = Clinic.objects.select_related("doctor", "practice").filter(doctor__role__in=("doctor", "center_doctor"), doctor__archived_at__isnull=True)
    if request.method == "POST":
        clinics = clinics.select_for_update(of=("self",))
    clinic = get_object_or_404(clinics, pk=account_id)
    photo_action = request.POST.get("photo_action") if request.method == "POST" else None
    photo_error = ""
    photo_status = 200
    if photo_action is not None:
        if photo_action not in ("save", "delete"):
            return HttpResponseForbidden()
        from .portrait_portal import update_portrait
        try:
            photo_error = update_portrait(request, clinic, photo_action)
            photo_status = 400 if photo_error else 200
        except MedicalScannerUnavailable:
            photo_error = "خدمة فحص الصور غير متاحة حالياً."
            photo_status = 503
        if not photo_error:
            return redirect("portal-clinic-profile", account_id=account_id)
    data = request.POST if request.method == "POST" and photo_action is None else None
    form = ClinicProfileForm(data, instance=clinic)
    practice = clinic.practice
    initial = {key: getattr(practice, key) for key in PracticeForm.base_fields} if practice else {}
    point = getattr(clinic.doctor, "providerlocation", None)
    if point and clinic.doctor.role == "doctor":
        initial.update(latitude=point.latitude, longitude=point.longitude)
    location = PracticeForm(data, initial=initial)
    if data is not None and all((form.is_valid(), location.is_valid())):
        if location.cleaned_data["name"]:
            if not practice or any(getattr(practice, key) != value for key, value in location.cleaned_data.items()):
                if not practice or Clinic.objects.filter(practice=practice).exclude(pk=clinic.pk).exists():
                    clinic.practice = Practice.objects.create(
                        is_active=practice.is_active if practice else True, **location.cleaned_data,
                    )
                else:
                    Practice.objects.filter(pk=practice.pk).update(**location.cleaned_data)
            if clinic.doctor.role == "doctor" and data.get("latitude") and data.get("longitude"):
                ProviderLocation.objects.update_or_create(account_id=clinic.pk, defaults={
                    "latitude": location.cleaned_data["latitude"], "longitude": location.cleaned_data["longitude"],
                })
        else:
            clinic.practice = None
        clinic.specialty = None
        form.save()
        request.session["portal_clinic_updated"] = str(account_id)
        return redirect("portal-clinic-profile", account_id=account_id)
    updated = request.session.pop("portal_clinic_updated", None) == str(account_id)
    return admin_template(request, "admin_clinic_profile.html", status=400 if data is not None else photo_status,
                          clinic=clinic, form=form, location=location, updated=updated,
                          photo_error=photo_error, has_photo=DoctorPortrait.objects.filter(pk=clinic.pk).exists())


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
    account = get_object_or_404(Account, pk=account_id, archived_at__isnull=True)
    return redirect(reverse("portal-accounts", query={"role": account.role}))


@never_cache
@csrf_protect
@require_http_methods(["GET", "POST"])
def membership(request, account_id):
    if not request.user.is_authenticated or request.user.role != "admin":
        return HttpResponseForbidden()
    account = Account.objects.select_related("membership").exclude(role__in=("admin", "patient")).filter(
        pk=account_id, archived_at__isnull=True).first()
    if account is None:
        raise Http404
    status = 200
    error = ""
    if request.method == "POST":
        status = api_call(request, Subscriptions, "PUT", payload(request, ("starts", "ends")), pk=account_id).status_code
        if status == 204:
            return redirect(reverse("portal-accounts", query={"role": account.role}))
        error = "تعذر حفظ الاشتراك. تحقق من تاريخ البداية والنهاية."
    current = getattr(account, "membership", None)
    return admin_template(request, "admin_membership.html", status=status, account=account, error=error,
                          subscription=subscription_display(current.starts if current else None, current.ends if current else None))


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
