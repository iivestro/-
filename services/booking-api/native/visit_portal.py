"""Serve original portal layouts with same-origin Django transport."""
from html import escape
from pathlib import Path
import re
from secrets import token_urlsafe

from django.http import FileResponse, Http404, HttpResponse, HttpResponseForbidden
from django.shortcuts import redirect
from django.views.decorators.http import require_safe


PACKAGED = Path(__file__).with_name("visit_assets")
CHECKOUT = (Path(__file__).resolve().parent / "../../..").resolve()
SOURCE_ASSETS = {
    "index-1.css": ("assets/css/index-1.css", "text/css; charset=utf-8"),
    "hader-logo.webp": ("visual/hader-logo.webp", "image/webp"),
    "home-admin-1.css": ("assets/css/home-admin-1.css", "text/css; charset=utf-8"),
    "home-admin-2.css": ("assets/css/home-admin-2.css", "text/css; charset=utf-8"),
    "home-admin-inline-01.js": ("assets/js/pages/home-admin-inline-01.js", "text/javascript; charset=utf-8"),
    "visit-services-1.css": ("assets/css/visit-services-1.css", "text/css; charset=utf-8"),
    "hader-theme.css": ("visual/hader-theme.css", "text/css; charset=utf-8"),
    "atelier.css": ("visual/atelier.css", "text/css; charset=utf-8"),
    "hader-unified.css": ("visual/hader-unified.css", "text/css; charset=utf-8"),
    "hader-patient.css": ("visual/hader-patient.css", "text/css; charset=utf-8"),
    "bell.js": ("bell.js", "text/javascript; charset=utf-8"),
    "native-session.js": ("assets/js/api/native-session.js", "text/javascript; charset=utf-8"),
    "visit-services-inline-01.js": ("assets/js/pages/visit-services-inline-01.js", "text/javascript; charset=utf-8"),
    "notifications-1.css": ("assets/css/notifications-1.css", "text/css; charset=utf-8"),
    "notifications-inline-01.js": ("assets/js/pages/notifications-inline-01.js", "text/javascript; charset=utf-8"),
    "inbox.js": ("inbox.js", "text/javascript; charset=utf-8"),
    "emergency-1.css": ("assets/css/emergency-1.css", "text/css; charset=utf-8"),
    "emergency-chat-1.css": ("assets/css/emergency-chat-1.css", "text/css; charset=utf-8"),
    "emergency-inline-01.js": ("assets/js/pages/emergency-inline-01.js", "text/javascript; charset=utf-8"),
    "emergency-chat-inline-01.js": ("assets/js/pages/emergency-chat-inline-01.js", "text/javascript; charset=utf-8"),
    "home-provider-1.css": ("assets/css/home-provider-1.css", "text/css; charset=utf-8"),
    "home-provider-2.css": ("assets/css/home-provider-2.css", "text/css; charset=utf-8"),
    "home-provider-3.css": ("assets/css/home-provider-3.css", "text/css; charset=utf-8"),
    "home-provider-4.css": ("assets/css/home-provider-4.css", "text/css; charset=utf-8"),
    "home-documents.js": ("assets/js/pages/home-documents.js", "text/javascript; charset=utf-8"),
    "home-provider-inline-01.js": ("assets/js/pages/home-provider-inline-01.js", "text/javascript; charset=utf-8"),
    "home-services-1.css": ("assets/css/home-services-1.css", "text/css; charset=utf-8"),
    "home-services-2.css": ("assets/css/home-services-2.css", "text/css; charset=utf-8"),
    "home-services-inline-01.js": ("assets/js/pages/home-services-inline-01.js", "text/javascript; charset=utf-8"),
    "baghdad-dates.js": ("assets/js/api/baghdad-dates.js", "text/javascript; charset=utf-8"),
    "native-home.js": ("assets/js/api/native-home.js", "text/javascript; charset=utf-8"),
    "admin-representatives-1.css": ("assets/css/admin-representatives-1.css", "text/css; charset=utf-8"),
    "admin-representatives-inline-01.js": ("assets/js/pages/admin-representatives-inline-01.js", "text/javascript; charset=utf-8"),
    "admin-representatives-actions.js": ("assets/js/pages/admin-representatives-actions.js", "text/javascript; charset=utf-8"),
    "representative-1.css": ("assets/css/representative-1.css", "text/css; charset=utf-8"),
    "representative-inline-01.js": ("assets/js/pages/representative-inline-01.js", "text/javascript; charset=utf-8"),
    "representative-actions.js": ("assets/js/pages/representative-actions.js", "text/javascript; charset=utf-8"),
    "representatives-1.css": ("assets/css/representatives-1.css", "text/css; charset=utf-8"),
    "representatives-inline-01.js": ("assets/js/pages/representatives-inline-01.js", "text/javascript; charset=utf-8"),
    "representatives-actions.js": ("assets/js/pages/representatives-actions.js", "text/javascript; charset=utf-8"),
}
ROOT_ASSETS = {
    "manifest.webmanifest": ("manifest.webmanifest", "application/manifest+json"),
    "push-worker.js": ("push-worker.js", "text/javascript; charset=utf-8"),
    "balsam-192.png": ("app-icons/balsam-192.png", "image/png"),
    "balsam-512.png": ("app-icons/balsam-512.png", "image/png"),
}
SCRIPT = re.compile(r'<script\b[^>]*\bsrc="([^"]+)"[^>]*>\s*</script>', re.IGNORECASE)
ASSET = re.compile(r'\b(href|src)="([^"]+)"', re.IGNORECASE)


def static_file(name, root_path):
    return PACKAGED / name if PACKAGED.is_dir() else CHECKOUT / root_path


def page_response(filename, entry, *, scripts=("bell.js",), browser_push=False):
    html = static_file(filename, filename).read_text(encoding="utf8")
    # Keep the original HTML and CSS, removing the legacy SDK, configuration and global portal scripts.
    local_scripts = ({SOURCE_ASSETS[name][0] for name in ("native-session.js", entry, *scripts)}
                     if entry is not None else set())
    nonce = token_urlsafe(32) if entry is not None else None

    def trusted_script(match):
        if match[1].removeprefix("./") not in local_scripts:
            return ""
        # Only scripts explicitly retained from the packaged template receive trust.
        return re.sub(r"<script\\b", f'<script nonce="{nonce}"', match[0], count=1, flags=re.IGNORECASE)

    html = SCRIPT.sub(trusted_script, html)
    paths = {info[0]: name for name, info in SOURCE_ASSETS.items()}

    def asset_url(match):
        value = match[2]
        key = value.split("?", 1)[0].removeprefix("./")
        if match[1] == "href" and key == "index.html":
            return f'{match[1]}="/"'
        if key in paths:
            return f'{match[1]}="/visit-assets/{escape(paths[key], quote=True)}"'
        return match[0]

    html = ASSET.sub(asset_url, html).replace("<html ", '<html data-hader-engine="django" ', 1)
    response = HttpResponse(html, content_type="text/html; charset=utf-8")
    response["Cache-Control"] = "no-store"
    response["Content-Security-Policy"] = (
        "default-src 'none'; "
        + ("script-src 'none'; " if entry is None else "script-src 'self'; ")
        + "connect-src 'self'; style-src 'self'; "
        "style-src-attr 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; "
        "frame-ancestors 'none'; form-action 'none'"
        + ("; worker-src 'self'; manifest-src 'self'" if browser_push else "")
    )
    if nonce is not None:
        # Observe nonce-only execution before replacing the enforced same-origin policy.
        # No remote report collector: browser diagnostics stay local and contain no telemetry uploads.
        response["Content-Security-Policy-Report-Only"] = response["Content-Security-Policy"].replace(
            "script-src 'self';", f"script-src 'nonce-{nonce}'; script-src-attr 'none'; object-src 'none';", 1
        )
    response["Referrer-Policy"] = "same-origin"
    response["X-Frame-Options"] = "DENY"
    return response


@require_safe
def landing(request):
    response = page_response("index.html", None, scripts=(), browser_push=True)
    # The existing manifest uses the packaged 192 and 512 pixel application icons.
    response.content = response.content.replace(b"./app-icons/balsam-180.png", b"/app-icons/balsam-192.png")
    return response


@require_safe
def visit_services(request):
    return page_response("visit-services.html", "visit-services-inline-01.js")


@require_safe
def home_admin(request):
    if not request.user.is_authenticated or request.user.role != "admin":
        return HttpResponseForbidden()
    return page_response("home-admin.html", "home-admin-inline-01.js")


@require_safe
def notifications(request):
    return page_response("notifications.html", "notifications-inline-01.js",
                         scripts=("inbox.js",), browser_push=True)


@require_safe
def emergency_doctor(request):
    return page_response("emergency.html", "emergency-inline-01.js", scripts=())


@require_safe
def emergency_guest(request):
    return page_response("emergency-chat.html", "emergency-chat-inline-01.js", scripts=())


@require_safe
def home_services(request):
    return page_response("home-services.html", "home-services-inline-01.js", scripts=("native-home.js", "baghdad-dates.js", "home-documents.js"))


@require_safe
def home_provider(request):
    return page_response("home-provider.html", "home-provider-inline-01.js", scripts=("native-home.js", "baghdad-dates.js", "home-documents.js"))


@require_safe
def representative_admin(request):
    if not request.user.is_authenticated:
        return redirect("/admin.html")
    if request.user.role != "admin":
        return HttpResponseForbidden()
    return page_response("admin-representatives.html", "admin-representatives-inline-01.js",
                         scripts=("admin-representatives-actions.js",))


@require_safe
def representative_login(request):
    return page_response("representatives.html", "representatives-inline-01.js",
                         scripts=("representatives-actions.js",))


@require_safe
def representative_workspace(request):
    return page_response("representative.html", "representative-inline-01.js",
                         scripts=("representative-actions.js",))


@require_safe
def visit_asset(request, name):
    if name not in SOURCE_ASSETS:
        raise Http404
    return asset_response(name, SOURCE_ASSETS[name])


@require_safe
def notification_asset(request, name):
    return asset_response(name, ROOT_ASSETS[name])


def asset_response(name, asset):
    source, mime = asset
    try:
        file = static_file(name, source).open("rb")
    except FileNotFoundError as error:
        raise Http404 from error
    response = FileResponse(file, content_type=mime)
    response["Cache-Control"] = "public, max-age=300"
    response["X-Content-Type-Options"] = "nosniff"
    return response
