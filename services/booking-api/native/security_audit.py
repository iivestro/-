"""Structured security events without request bodies, recipient data or object IDs."""
import json
import logging
from uuid import uuid4

from django.utils import timezone
from django.utils.crypto import salted_hmac
from django.conf import settings
from ipaddress import ip_address

from .models import AdministrationEvent, DoctorTalkRoom, HomeRequest, MedicalAccessAudit


LOGGER = logging.getLogger("hader.security_audit")
SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
AUTH_ROUTES = {"", "v2/session", "v2/activate", "v2/patients", "portal/activate", "portal/login",
               "portal/register/<str:kind>", "portal/representative-verify", "v2/representatives/register", "v2/representatives/verify", "patients.html", "doctor.html",
               "medical-center.html", "representative.html", "representatives.html", "home-provider.html",
               "admin.html", "emergency.html"}


def actor(request):
    user = request.user
    if user.is_authenticated:
        return str(user.pk), user.role
    return None, None


def category(route, method, role):
    if method not in SAFE_METHODS and route in AUTH_ROUTES:
        return "authentication"
    if (route.startswith(("v2/admin/", "portal/admin/", "admin-")) or
            role == "admin" and method not in SAFE_METHODS and route.startswith(("v2/", "portal/"))):
        return "administration"
    if route == "v2/medical/history":
        return "medical_history"
    if (route.startswith(("v2/medical/records", "v2/clinical/patients/", "portal/charts/",
                          "portal/home-files/"))
            or route.startswith("v2/home/requests/") and "/files" in route
            or route.startswith("v2/talk-to-doctor/rooms/") and "/images" in route):
        return "private_file"
    return ""


def patient_target(request, match, account_id, role):
    route, kwargs = match.route, match.kwargs
    if route.startswith(("v2/clinical/patients/", "portal/charts/")):
        return kwargs.get("patient_id"), str(kwargs.get("pk", ""))
    if route.startswith(("v2/medical/records", "v2/medical/history")) and role == "patient":
        return account_id, str(kwargs.get("pk", ""))
    if route.startswith(("v2/home/requests/", "portal/home-files/")) and (
            "/files" in route or route.startswith("portal/home-files/")):
        patient = HomeRequest.objects.filter(pk=kwargs.get("pk")).values_list("patient_id", flat=True).first()
        return patient, str(kwargs.get("document") or kwargs.get("pk", ""))
    if route.startswith("v2/talk-to-doctor/rooms/") and "/images" in route:
        patient = DoctorTalkRoom.objects.filter(pk=kwargs.get("pk")).values_list("patient_id", flat=True).first()
        return patient, str(kwargs.get("message", ""))
    return None, ""


def network_fingerprint(request):
    # The production proxy overwrites X-Forwarded-For and the API has no public port.
    value = request.META.get("REMOTE_ADDR", "")
    if settings.HADER_REQUIRE_POLICIES:
        value = request.META.get("HTTP_X_FORWARDED_FOR", value)
    try:
        address = str(ip_address(value))
    except ValueError:
        return ""
    return salted_hmac("hader.medical_access_network", address, algorithm="sha256").hexdigest()


def operation_name(request, match):
    """Describe operations without recording form values or file identifiers."""
    labels = {
        "managers": "إدارة المستخدمين", "manager": "حساب المستخدم", "provider-archive": "حذف مقدم خدمة",
        "talk-account": "حساب طبيب المحادثة", "talk-create": "إضافة طبيب محادثة",
        "portal-doctor-talk": "تحدث مع طبيب", "portal-compliance": "الخصوصية",
        "portal-admin-bookings": "حجوزات المراجعين", "portal-admin-metrics": "التقارير",
        "portal-accounts": "الحسابات", "portal-create-doctor": "إضافة طبيب",
        "portal-account-access": "صلاحية الدخول", "portal-membership": "الاشتراكات",
        "portal-clinic-profile": "ملف العيادة", "portal-center-profile": "ملف المركز",
        "portal-account-profile": "الملف الشخصي", "licenses": "مسار التراخيص المتوقف",
        "office-approval": "الاعتماد المكتبي", "portal-complaints": "الشكاوى والمشاكل",
        "complaint-image": "صورة شكوى",
        "license-file": "تنزيل وثيقة ترخيص", "doctor-portrait-admin": "صور الأطباء",
        "portal-governance-cases": "المعاملات القانونية", "portal-patient-phone": "هاتف المراجع",
    }
    section = labels.get(match.url_name, "الإدارة")
    if match.url_name == "portal-section":
        section = {"notifications": "التنبيهات", "support": "الدعم", "offers": "العروض",
                   "home-admin": "الخدمات المنزلية", "rep-admin": "المندوبون"}.get(match.kwargs.get("item"), section)
    if request.method in SAFE_METHODS:
        return "عرض · " + section
    action = getattr(request, "admin_activity", "تعديل")
    return action + " · " + section


class SecurityAudit:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        before = (None, None) if request.method in SAFE_METHODS else actor(request)
        response = self.get_response(request)
        match = request.resolver_match
        if match is None:
            return response
        event = category(match.route, request.method, before[1])
        if event:
            account_id, role = before if before[0] else actor(request)
            if account_id and role == "admin" and event == "administration":
                AdministrationEvent.objects.create(actor_id=account_id, operation=operation_name(request, match), status=response.status_code)
            correlation = uuid4().hex
            response["X-Hader-Request-ID"] = correlation
            if event in ("medical_history", "private_file") and account_id and 200 <= response.status_code < 300:
                patient, object_id = patient_target(request, match, account_id, role)
                if patient:
                    MedicalAccessAudit.objects.create(
                        actor_id=account_id, patient_id=patient, object_id=object_id,
                        route=match.route, method=request.method, request_id=correlation,
                        network_fingerprint=network_fingerprint(request),
                    )
            LOGGER.info(json.dumps({
                "event":event, "time":timezone.now().isoformat(), "request_id":correlation,
                "route":match.route, "method":request.method, "status":response.status_code,
                "actor_id":account_id, "actor_role":role,
            }, separators=(",", ":")))
        return response
