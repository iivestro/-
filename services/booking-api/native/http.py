from django.conf import settings
from django.core.cache import cache
from django.db import connection
from django.http import JsonResponse
from django.views.decorators.http import require_GET
from rest_framework.exceptions import ParseError
from rest_framework.parsers import JSONParser

from .medical_files import scanner_ready


class ObjectParser(JSONParser):
    def parse(self, stream, media_type=None, parser_context=None):
        data = super().parse(stream, media_type, parser_context)
        if not isinstance(data, dict):
            raise ParseError("Expected a JSON object.")
        return data


@require_GET
def health(request):
    return JsonResponse({"service": "hader-native", "version": 2, "status": "ok"})


@require_GET
def ready(request):
    from .views import storage
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
        cache.get("readiness-probe")
        storage().head_bucket(Bucket=settings.S3_BUCKET, **settings.S3_OWNER_PARAMETERS)
        if not scanner_ready():
            return JsonResponse({"status": "unavailable"}, status=503)
    except Exception:
        return JsonResponse({"status": "unavailable"}, status=503)
    return JsonResponse({"status": "ready"})

class PrivateAPIResponses:
    """Protect clinical, authentication and guest responses even outside the staging proxy."""
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        if request.path.startswith(("/v2/", "/functions/v1/emergency-chat")):
            response["Cache-Control"] = "private, no-store"
            response["Pragma"] = "no-cache"
            response["X-Content-Type-Options"] = "nosniff"
        if settings.HADER_MOBILE_ADMIN_ONLY:
            match = getattr(request, "resolver_match", None)
            if (not match or match.url_name != "portrait-asset"
                    or not response.get("Cache-Control", "").startswith("public,")):
                response["Cache-Control"] = "private, no-store"
            # Preserve the view-specific CSP; use a restrictive fallback for API/errors/assets.
            response.setdefault("Content-Security-Policy",
                                "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
            response.setdefault("X-Frame-Options", "DENY")
            response.setdefault("Permissions-Policy",
                                "camera=(), microphone=(), geolocation=(), payment=(), usb=()")
            response.setdefault("Cross-Origin-Embedder-Policy", "require-corp")
            response.setdefault("Cross-Origin-Resource-Policy", "same-origin")
        return response
