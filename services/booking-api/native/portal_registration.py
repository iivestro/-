"""Same-origin public registration forms for the independent portal."""

from django.conf import settings
from django.http import Http404
from django.shortcuts import redirect
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_http_methods

from .portal_features import Field
from .portal_pages import api_call, screen
from .representative_registration import RepresentativeRegistration, VerifyRepresentative
from .views import Register


COMMON = (
    Field("full_name", "الاسم الكامل"),
    Field("phone", "رقم الهاتف", "tel"),
    Field("governorate", "المحافظة"),
)
PASSWORD = Field("password", "كلمة المرور", "password")
EMAIL = Field("email", "البريد الإلكتروني", "email")
FORMS = {
    "patient": (
        "إنشاء حساب مراجع",
        Register,
        (*COMMON, Field("age", "العمر", "number"), PASSWORD),
        201,
    ),
    "representative": (
        "إنشاء حساب مندوب",
        RepresentativeRegistration,
        (
            *COMMON,
            EMAIL,
            PASSWORD,
            Field("employer_name", "اسم الجهة"),
            Field(
                "employer_type",
                "نوع الجهة",
                choices=(("company", "شركة"), ("scientific_office", "مكتب علمي")),
            ),
        ),
        202,
    ),
}


def data_for(request, fields):
    return {field.name: request.POST.get(field.name, "") for field in fields}


def form_page(request, *, title, fields, status=200, values=None, message=""):
    return screen(
        request,
        status,
        template="public_account_form.html",
        title=title,
        fields=fields,
        values=values or {},
        message=message,
    )


@never_cache
@csrf_protect
@require_http_methods(["GET", "POST"])
def register(request, kind):
    if kind not in FORMS:
        raise Http404
    if request.user.is_authenticated:
        return redirect("portal-start")
    title, view, fields, success = FORMS[kind]
    if request.method == "GET":
        return form_page(request, title=title, fields=fields)
    data = data_for(request, fields)
    response = api_call(request, view, "POST", data)
    if response.status_code == success:
        if kind == "patient":
            request.session["portal_registration_message"] = "أُنشئ حسابك. سجّل الدخول برقم الهاتف."
            return redirect("/patients.html")
        if settings.HADER_MOBILE_ADMIN_ONLY:
            return screen(
                request,
                template="mobile_activation_complete.html",
                message="تم استلام الطلب. انتظر موافقة الإدارة ثم سجّل الدخول من حاضر برو.",
            )
        return redirect("portal-representative-verify")
    data.pop("password", None)
    return form_page(
        request,
        title=title,
        fields=fields,
        status=response.status_code,
        values=data,
        message="تحقق من بيانات الحساب. إذا سبق إنشاء الطلب فاستخدم بياناتك الحالية.",
    )


@never_cache
@csrf_protect
@require_http_methods(["GET", "POST"])
def verify_representative(request):
    if request.user.is_authenticated:
        return redirect("portal-start")
    fields = (
        Field("account_id", "معرّف الحساب من الرسالة"),
        Field("token", "رمز تأكيد البريد"),
        EMAIL,
        PASSWORD,
    )
    title = "تأكيد البريد الإلكتروني للمندوب"
    if request.method == "GET":
        return form_page(
            request,
            title=title,
            fields=fields,
            values={"account_id": request.GET.get("account", "")[:36]},
            message="أدخل البيانات من رسالة التحقق، ثم انتظر موافقة الإدارة.",
        )
    data = data_for(request, fields)
    response = api_call(request, VerifyRepresentative, "POST", data)
    if response.status_code == 204:
        if settings.HADER_MOBILE_ADMIN_ONLY:
            return screen(
                request,
                template="mobile_activation_complete.html",
                message="تأكد البريد الإلكتروني. انتظر موافقة الإدارة ثم سجّل الدخول من حاضر برو.",
            )
        request.session["portal_registration_message"] = (
            "تأكد البريد الإلكتروني. بانتظار موافقة الإدارة."
        )
        return redirect("/representatives.html")
    data.pop("password", None)
    data.pop("token", None)
    return form_page(
        request,
        title=title,
        fields=fields,
        status=response.status_code,
        values=data,
        message="تعذر تأكيد البريد. تحقق من معلومات الحساب والرمز.",
    )
