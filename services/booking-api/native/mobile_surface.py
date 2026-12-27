"""Production presentation boundary; existing API authorization remains authoritative."""
from django.conf import settings
from django.contrib.auth import logout
from django.http import HttpResponseForbidden, HttpResponseNotFound


ADMIN_HTML = frozenset({
    "provider-archive", "portal-hospitals", "portal-doctor-talk", "portal-complaints", "complaint-image", "office-approval", "portal-compliance", "portal-governance-cases", "portal-start", "portal-index", "portal-login", "portal-section",
    "portal-admin-bookings", "portal-admin-metrics", "portal-accounts", "portal-create-doctor",
    "portal-account-profile", "portal-center-profile", "portal-clinic-profile",
    "licenses", "license-file", "managers", "manager", "talk-account", "talk-create", "portal-patient-phone",
    "portal-account-access", "portal-membership", "doctor-portrait-admin",
    "portal-original-representative-admin", "portal-original-home-admin",
    "portal-original-notifications",
})
# Transitional onboarding remains until native registration and activation are ready.
RETIRED_ROUTES = frozenset({"v2/activate", "v2/representatives/verify", "v2/admin/invitations",
                           "functions/v1/emergency-chat", "emergency.html", "emergency-chat.html"})
ASSETS = frozenset({"portrait-asset", "doctor-portrait", "center-portrait", "visit-asset"})
PUBLIC_ASSETS = frozenset({"manifest.webmanifest", "push-worker.js",
                           "app-icons/balsam-192.png", "app-icons/balsam-512.png"})


class MobileAdminSurface:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        return self.get_response(request)

    def process_view(self, request, view_func, view_args, view_kwargs):
        match = request.resolver_match
        route, name = match.route, match.url_name
        if request.user.is_authenticated and request.user.role == "emergency_doctor":
            logout(request)
        if (route == "functions/v1/emergency-chat"
                or route.startswith(("v2/emergency/", "portal/emergency/"))
                or name == "portal-section" and view_kwargs.get("item") == "emergency"):
            return HttpResponseNotFound()
        if not settings.HADER_MOBILE_ADMIN_ONLY:
            return None
        if (route in RETIRED_ROUTES or route.startswith(("v2/emergency/", "portal/emergency/"))
                or name in {"portal-activate", "portal-representative-verify"}
                or name == "portal-section" and view_kwargs.get("item") == "emergency"):
            return HttpResponseNotFound()
        if (route.startswith("v2/")
                or route in {"health", "ready"} or name in ASSETS
                or name in {"legal-delete", "legal-privacy", "legal-terms", "legal-support"}
                or route in PUBLIC_ASSETS):
            return None
        if not settings.HADER_NATIVE_ONBOARDING_ONLY:
            if name == "portal-register" and view_kwargs.get("kind") == "representative":
                return None
        if name in ADMIN_HTML or route == "admin.html":
            if request.user.is_authenticated and request.user.role != "admin":
                return HttpResponseForbidden()
            if name == "portal-original-notifications" and not request.user.is_authenticated:
                return HttpResponseForbidden()
            return None
        return HttpResponseNotFound()
