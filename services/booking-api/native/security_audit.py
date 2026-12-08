"""Structured security events without request bodies, recipient data or object IDs."""

import json
import logging
from uuid import uuid4

from django.utils import timezone


LOGGER = logging.getLogger("hader.security_audit")
SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
AUTH_ROUTES = {
    "",
    "v2/session",
    "v2/activate",
    "v2/patients",
    "portal/activate",
    "portal/login",
    "portal/register/<str:kind>",
    "portal/representative-verify",
    "v2/representatives/register",
    "v2/representatives/verify",
    "patients.html",
    "doctor.html",
    "medical-center.html",
    "representative.html",
    "representatives.html",
    "home-provider.html",
    "admin.html",
    "emergency.html",
}


def actor(request):
    user = request.user
    if user.is_authenticated:
        return str(user.pk), user.role
    return None, None


def category(route, method, role):
    if method not in SAFE_METHODS and route in AUTH_ROUTES:
        return "authentication"
    if (
        route.startswith(("v2/admin/", "portal/admin/", "admin-"))
        or role == "admin"
        and method not in SAFE_METHODS
        and route.startswith(("v2/", "portal/"))
    ):
        return "administration"
    if route == "v2/medical/history":
        return "medical_history"
    if (
        route.startswith(
            ("v2/medical/records", "v2/clinical/patients/", "portal/charts/", "portal/home-files/")
        )
        or route.startswith("v2/home/requests/")
        and "/files" in route
        or route.startswith(("v2/emergency/chats/", "v2/emergency/guest/"))
        and "/images" in route
    ):
        return "private_file"
    return ""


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
            correlation = uuid4().hex
            response["X-Hader-Request-ID"] = correlation
            LOGGER.info(
                json.dumps(
                    {
                        "event": event,
                        "time": timezone.now().isoformat(),
                        "request_id": correlation,
                        "route": match.route,
                        "method": request.method,
                        "status": response.status_code,
                        "actor_id": account_id,
                        "actor_role": role,
                    },
                    separators=(",", ":"),
                )
            )
        return response
