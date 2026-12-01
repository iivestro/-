"""Independent local session and patient-owned private-file prototype."""
import json
from django.contrib.auth import authenticate, login, logout
from django.http import JsonResponse, FileResponse
from django.middleware.csrf import get_token
from django.views.decorators.http import require_GET, require_POST
from .models import Report
from .storage import open_verified


def reply(payload, status=200):
    result = JsonResponse(payload, status=status)
    result["Cache-Control"] = "no-store, private"
    result["X-Content-Type-Options"] = "nosniff"
    return result


def csrf_failure(request, reason=""):
    return reply({"error": "csrf_denied"}, 403)


def active_account(request):
    user = request.user
    return user if user.is_authenticated and user.approved else None


@require_GET
def csrf(request):
    return reply({"csrfToken": get_token(request)})


@require_POST
def sign_in(request):
    if request.content_type != "application/json":
        return reply({"error": "invalid_request"}, 415)
    try:
        raw = request.body
        if len(raw) > 8192:
            return reply({"error": "invalid_request"}, 413)
        data = json.loads(raw)
        if not isinstance(data, dict) or set(data) != {"username", "password"}:
            raise ValueError()
        username, password = data["username"], data["password"]
        if not isinstance(username, str) or not 1 <= len(username) <= 150 or not isinstance(password, str) or not 1 <= len(password) <= 128:
            raise ValueError()
    except (ValueError, UnicodeError):
        return reply({"error": "invalid_request"}, 400)
    user = authenticate(request, username=username, password=password)
    if user is None or not user.approved:
        return reply({"error": "invalid_credentials"}, 401)
    login(request, user)
    return reply({"id": str(user.pk), "role": user.role})


@require_POST
def sign_out(request):
    logout(request)
    return reply({"success": True})


@require_GET
def session(request):
    user = active_account(request)
    if user is None:
        return reply({"error": "unauthorized"}, 401)
    return reply({"id": str(user.pk), "role": user.role})


@require_GET
def report_list(request):
    user = active_account(request)
    if user is None:
        return reply({"error": "unauthorized"}, 401)
    if user.role != "patient":
        return reply({"error": "forbidden"}, 403)
    rows = list(Report.objects.filter(patient=user).order_by("-created_at", "id").values("id", "title", "mime_type", "size")[:51])
    return reply({"rows": rows[:50], "hasMore": len(rows) > 50})


@require_GET
def report_download(request, report_id):
    user = active_account(request)
    if user is None:
        return reply({"error": "unauthorized"}, 401)
    if user.role != "patient":
        return reply({"error": "forbidden"}, 403)
    report = Report.objects.filter(pk=report_id, patient=user).first()
    if report is None:
        return reply({"error": "not_found"}, 404)
    try:
        stream = open_verified(report)
    except (OSError, ValueError, RuntimeError):
        return reply({"error": "file_unavailable"}, 503)
    # Generic filename avoids leaking user-provided names into response headers.
    extension = {"application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}[report.mime_type]
    result = FileResponse(stream, as_attachment=True, filename="report." + extension, content_type=report.mime_type)
    result["Cache-Control"] = "no-store, private"
    result["X-Content-Type-Options"] = "nosniff"
    result["Content-Security-Policy"] = "default-src 'none'; sandbox"
    return result
