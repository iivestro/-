from pathlib import Path

from django.http import FileResponse, Http404
from django.views.decorators.http import require_safe


@require_safe
def portal(request, name):
    files = {
        "patients.html": ("patients.html", "text/html; charset=utf-8"),
        "doctor.html": ("doctor.html", "text/html; charset=utf-8"),
        "native-session.js": ("native-session.js", "text/javascript; charset=utf-8"),
        "portals.js": ("portals.js", "text/javascript; charset=utf-8"),
        "portals.css": ("portals.css", "text/css; charset=utf-8"),
    }
    if name not in files:
        raise Http404
    filename, content_type = files[name]
    response = FileResponse((Path(__file__).with_name("stage_portals") / filename).open("rb"),
                            content_type=content_type)
    response["Cache-Control"] = "no-store"
    response["Content-Security-Policy"] = (
        "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; "
        "base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
    return response
