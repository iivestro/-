"""Explicit local-only asset allowlist; shares existing booking components."""
from pathlib import Path
from django.http import HttpResponse, Http404
from django.views.decorators.http import require_GET, require_POST
from . import booking_domain
from .booking_views import handle

ROOT = Path(__file__).resolve().parents[3]
LOCAL = Path(__file__).resolve().parent / "portal"
VENDOR = ROOT / "web/notifications/node_modules"
ASSETS = {
    "portal.js": (LOCAL / "portal.js", "text/javascript; charset=utf-8"),
    "api-client.js": (LOCAL / "api-client.js", "text/javascript; charset=utf-8"),
    "services.js": (LOCAL / "services.js", "text/javascript; charset=utf-8"),
    "representatives.js": (LOCAL / "representatives.js", "text/javascript; charset=utf-8"),
    "home.js": (LOCAL / "home.js", "text/javascript; charset=utf-8"),
    "emergency.js": (LOCAL / "emergency.js", "text/javascript; charset=utf-8"),
    "administration.js": (LOCAL / "administration.js", "text/javascript; charset=utf-8"),
    "booking-form.js": (ROOT / "assets/js/patient/booking-form.js", "text/javascript; charset=utf-8"),
    "appointment-dashboard.js": (ROOT / "assets/js/pages/appointment-dashboard.js", "text/javascript; charset=utf-8"),
    "react.js": (VENDOR / "react/umd/react.production.min.js", "text/javascript; charset=utf-8"),
    "react-dom.js": (VENDOR / "react-dom/umd/react-dom.production.min.js", "text/javascript; charset=utf-8"),
    "theme.css": (ROOT / "balsam-demo/balsam-theme.css", "text/css; charset=utf-8"),
}


def file_response(path, content_type):
    if not path.is_file():
        raise Http404
    response = HttpResponse(path.read_bytes(), content_type=content_type)
    response["Cache-Control"] = "no-store"
    response["X-Content-Type-Options"] = "nosniff"
    response["Content-Security-Policy"] = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
    return response


@require_GET
def portal(request):
    return file_response(LOCAL / "index.html", "text/html; charset=utf-8")


@require_GET
def asset(request, name):
    if name not in ASSETS:
        raise Http404
    return file_response(*ASSETS[name])


@require_POST
def directory(request):
    def operation(account, data):
        if set(data) != {"page"}:
            raise ValueError()
        return booking_domain.directory(account, data["page"])
    return handle(request, operation)
