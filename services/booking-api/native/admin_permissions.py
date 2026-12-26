"""Server-side delegation: unlisted administration routes are denied by default."""
from django.http import HttpResponseForbidden
from django.urls import resolve, Resolver404
from urllib.parse import urlsplit, parse_qs

from .models import Account, Delegation

SCOPES = (
    ("patients", "إدارة المراجعين"), ("providers", "الأطباء والمراكز"),
    ("home", "التمريض والمختبرات"), ("bookings", "الحجوزات والإلغاء"),
    ("representatives", "المندوبون"), ("talk", "أطباء المحادثة"),
    ("metrics", "المؤشرات"), ("notifications", "التنبيهات"), ("offers", "العروض"),
    ("support", "الدعم الفني"), ("complaints", "الشكاوى"), ("privacy", "الخصوصية"), ("hospital", "إدارة المستشفى"),
)
KEYS = frozenset(key for key, _ in SCOPES)
ROLE_SCOPE = {"patient": "patients", "doctor": "providers", "center_doctor": "providers",
              "medical_center": "providers", "home_service_provider": "home",
              "representative": "representatives", "talk_doctor": "talk", "hospital": "hospital"}
SECTION = {"rep-admin": "representatives", "home-admin": "home", "notifications": "notifications",
           "offers": "offers", "support": "support"}
NAMES = {
    "portal-hospitals": "hospital",
    "portal-admin-bookings": "bookings", "portal-admin-metrics": "metrics",
    "portal-create-doctor": "providers", "portal-center-profile": "providers",
    "portal-clinic-profile": "providers", "portal-patient-phone": "patients",
    "doctor-portrait-admin": "providers", "doctor-portrait": "providers", "center-portrait": "providers",
    "portal-doctor-talk": "talk", "talk-create": "talk", "talk-account": "talk",
    "portal-complaints": "complaints", "complaint-image": "complaints",
    "portal-compliance": "privacy", "portal-governance-cases": "privacy",
    "portal-original-representative-admin": "representatives",
    "portal-original-home-admin": "home", "portal-original-notifications": "notifications",
}
TARGET_NAMES = {
    "portal-hospitals": "hospital","portal-account-profile", "portal-account-access", "portal-membership",
                "office-approval", "provider-archive"}
API = {
    "v2/admin/bookings": "bookings", "v2/bookings/decision": "bookings",
    "v2/home/requests/<int:pk>/decision": "bookings",
    "v2/admin/metrics": "metrics", "v2/admin/metrics/trends": "metrics",
    "v2/admin/accounts": "providers", "v2/admin/locations": "providers",
    "v2/admin/locations/<uuid:pk>": "providers",
    "v2/admin/home/providers": "home", "v2/admin/home/providers/<uuid:pk>": "home",
    "v2/admin/home/providers/<uuid:pk>/renew": "home",
    "v2/admin/representatives": "representatives",
    "v2/admin/representatives/<uuid:pk>/renew": "representatives",
    "v2/admin/representatives/<uuid:pk>/status": "representatives",
    "v2/notifications": "notifications", "v2/notifications/<int:pk>/read": "notifications",
    "v2/offers": "offers", "v2/support": "support", "v2/support/<int:pk>": "support",
}
TARGET_API = {"v2/admin/accounts/<uuid:pk>/access", "v2/admin/subscriptions/<uuid:pk>",
              "v2/admin/profiles/<uuid:pk>/phone"}
PUBLIC_NAMES = {
    "portal-hospitals": "hospital","portal-start", "portal-index", "portal-login", "portrait-asset",
                "legal-privacy", "legal-terms", "legal-support", "visit-asset"}
PUBLIC_ROUTES = {"admin.html", "v2/session", "health", "ready", "openapi.json"}


def scopes_for(user):
    if not user.is_authenticated or user.role != "admin" or not user.is_active:
        return frozenset()
    delegation = Delegation.objects.filter(account=user).first()
    return None if delegation is None else KEYS.intersection(delegation.permissions)


def permitted(scopes, scope):
    return scopes is None or scope in scopes


def target_scope(pk):
    role = Account.objects.filter(pk=pk).values_list("role", flat=True).first()
    return ROLE_SCOPE.get(role)


def route_scope(match, role=""):
    name, route = match.url_name, match.route
    if name in PUBLIC_NAMES or route in PUBLIC_ROUTES:
        return "public"
    if name == "portal-section":
        return SECTION.get(match.kwargs.get("item"))
    if name == "portal-accounts":
        return ROLE_SCOPE.get(role)
    if name in TARGET_NAMES:
        return target_scope(match.kwargs.get("account_id"))
    if route in TARGET_API:
        return target_scope(match.kwargs.get("pk"))
    return NAMES.get(name) or API.get(route)


def allowed_url(scopes, url):
    if scopes is None:
        return True
    parts = urlsplit(url)
    try:
        match = resolve(parts.path)
    except Resolver404:
        return False
    scope = route_scope(match, parse_qs(parts.query).get("role", [""])[0])
    return scope == "public" or scope in scopes


class AdminDelegationBoundary:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        return self.get_response(request)

    def process_view(self, request, view_func, view_args, view_kwargs):
        user = request.user
        if not user.is_authenticated or user.role != "admin":
            return None
        scopes = scopes_for(user)
        request.hader_admin_scopes = scopes
        if scopes is None:
            return None
        scope = route_scope(request.resolver_match, request.GET.get("role", ""))
        if scope == "public" or scope in scopes:
            return None
        return HttpResponseForbidden()


def navigation(scopes):
    from django.urls import reverse
    accounts = reverse("portal-accounts")
    home = reverse("portal-section", args=["home-admin"])
    links = [
        ("الرئيسية", reverse("portal-start")),
        ("إدارة المراجعين", accounts + "?role=patient"),
        ("إدارة الحجوزات", reverse("portal-admin-bookings")),
        ("إضافة طبيب", reverse("portal-create-doctor")),
        ("إدارة الأطباء", accounts + "?role=doctor"),
        ("إدارة المندوبين", reverse("portal-section", args=["rep-admin"])),
        ("إدارة المراكز الطبية", accounts + "?role=medical_center"),
        ("إدارة أطباء المراكز", accounts + "?role=center_doctor"),
        ("إدارة المختبرات", home + "?kind=laboratory"),
        ("إدارة التمريض", home + "?kind=nursing"),
        ("تحدث مع طبيب", reverse("portal-doctor-talk")),
        ("إدارة المستشفى", reverse("portal-hospitals")),
        ("لوحة المؤشرات الرئيسية", reverse("portal-admin-metrics")),
        ("الحسابات والاشتراكات", accounts),
        ("الخصوصية", reverse("portal-compliance")),
        ("إدارة المستخدمين", reverse("managers")),
        ("التنبيهات", reverse("portal-section", args=["notifications"])),
        ("العروض", reverse("portal-section", args=["offers"])),
        ("الشكاوى والمشاكل", reverse("portal-complaints")),
        ("الدعم الفني", reverse("portal-section", args=["support"])),
    ]
    # Render only local paths; the template supplies the leading slash.
    return [(label, url[1:]) for label, url in links
            if url.startswith("/") and not url.startswith("//") and "\\" not in url
            and allowed_url(scopes, url)]
