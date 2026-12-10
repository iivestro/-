"""Read-only, operator-approved legal documents; never serve draft placeholders."""
from pathlib import Path

from django.conf import settings
from django.http import Http404
from django.shortcuts import render
from django.views.decorators.http import require_safe


DOCUMENTS = {
    "privacy": ("privacy.txt", "سياسة الخصوصية"),
    "terms": ("terms.txt", "شروط الاستخدام"),
    "support": ("support.txt", "معلومات التواصل والدعم"),
}
MAX_DOCUMENT_BYTES = 128 * 1024


def read_document(kind):
    directory = settings.HADER_LEGAL_DOCUMENT_DIR
    if not directory or kind not in DOCUMENTS:
        raise Http404
    filename, title = DOCUMENTS[kind]
    try:
        with (Path(directory) / filename).open("rb") as document:
            raw = document.read(MAX_DOCUMENT_BYTES + 1)
        if len(raw) > MAX_DOCUMENT_BYTES:
            raise Http404
        body = raw.decode("utf-8").strip()
    except (OSError, UnicodeError) as exc:
        raise Http404 from exc
    if not body:
        raise Http404
    return title, body


@require_safe
def legal_document(request, kind):
    title, body = read_document(kind)
    response = render(request, "legal_public.html", {"title": title, "body": body})
    response["Cache-Control"] = "no-store"
    response["Content-Security-Policy"] = "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
    response["X-Content-Type-Options"] = "nosniff"
    response["Referrer-Policy"] = "no-referrer"
    return response
