from django import forms
from django.core.validators import URLValidator
from django.core.paginator import Paginator
from django.db.models import Q
from django.http import Http404, HttpResponseForbidden
from django.shortcuts import get_object_or_404, redirect, render
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_http_methods, require_POST

from .account_access import AccountAccess, MANAGED_ROLES
from .directory import Phones
from .models import Account, CenterProfile
from .operations import Activate, Invite, Subscriptions
from .portal_features import ROLE_LABELS
from .portal_pages import api_call


INVITABLE = ("doctor", "center_doctor", "medical_center", "emergency_doctor")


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
    error = request.session.pop("portal_access_error", "")
    if request.method == "POST":
        data = payload(request, ("email", "role", "full_name", "governorate", "center", "daily_limit"))
        if data.get("role") not in INVITABLE:
            status = 400
        else:
            status = api_call(request, Invite, "POST", data).status_code
        if status in (200, 201):
            request.session["portal_invitation_sent"] = True
            return redirect("portal-accounts")
        error = {
            400: "تحقق من بيانات الدعوة والمركز المرتبط.",
            404: "المركز المحدد غير موجود.",
            409: "يوجد حساب فعّال أو حساب بدور مختلف على هذا العنوان.",
            429: "طلبات كثيرة. حاول مجدداً بعد دقيقة.",
        }.get(status, "تعذر إرسال الدعوة.")
    q = request.GET.get("q", "").strip()[:150]
    role = request.GET.get("role", "")
    rows = Account.objects.select_related("membership").order_by("full_name", "pk")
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
        account.may_edit_membership = account.role not in ("admin", "patient")
        account.may_toggle_access = account.role in MANAGED_ROLES and account.has_usable_password()
    return admin_template(request, "admin_accounts.html", status=status, page=page, query=q, role=role,
                          roles=ROLE_LABELS.items(), invited=request.session.pop("portal_invitation_sent", False),
                          invite_roles=[(role, ROLE_LABELS[role]) for role in INVITABLE], error=error)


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
def center_profile(request, account_id):
    if not request.user.is_authenticated or request.user.role != "admin":
        return HttpResponseForbidden()
    center = get_object_or_404(Account, pk=account_id, role="medical_center")
    profile = CenterProfile.objects.filter(account=center).values("name", "city", "address", "maps_url").first()
    initial = profile or {"name": center.full_name}
    form = CenterProfileForm(request.POST if request.method == "POST" else None, initial=initial)
    status = 200
    if request.method == "POST":
        if form.is_valid():
            CenterProfile.objects.update_or_create(account=center, defaults=form.cleaned_data)
            request.session["portal_center_updated"] = str(account_id)
            return redirect("portal-center-profile", account_id=account_id)
        status = 400
    updated = request.session.pop("portal_center_updated", None) == str(account_id)
    return admin_template(request, "admin_center_profile.html", status=status, center=center,
                          form=form, updated=updated)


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
                return redirect("portal-start")
            error = "تعذر تفعيل الدعوة. تحقق من الرمز ومعرّف الحساب وقوة كلمة المرور."
    return admin_template(request, "activate_account.html", status=status,
                          account_id=(request.POST.get("account_id") or request.GET.get("account", ""))[:36], error=error)
