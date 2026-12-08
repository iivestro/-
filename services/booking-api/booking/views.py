import json
import re
from functools import wraps
from django.http import JsonResponse
from django.views.decorators.http import require_http_methods
from django.views.decorators.csrf import csrf_exempt
from django.core.exceptions import RequestDataTooBig
from . import upstream
from .upstream import ApiError
from .services import create, decide
from .visit_services import visit_action, home_directory
from .clinical_services import (
    representative_action,
    medical_history,
    medical_records,
    emergency_doctor,
)
from .home_services import patient_home, provider_home
from .admin_services import admin_action
from .read_services import schedules, appointment_dashboard

ORIGIN = "https://iivestro.github.io"


def response(request, status, payload):
    result = JsonResponse(payload, status=status)
    result["Cache-Control"] = "no-store"
    result["Vary"] = "Origin"
    if request.headers.get("Origin") == ORIGIN:
        result["Access-Control-Allow-Origin"] = ORIGIN
        result["Access-Control-Allow-Methods"] = "POST, OPTIONS"
        result["Access-Control-Allow-Headers"] = "Authorization, Content-Type"
    return result


def legacy_method_response(view):
    """Preserve the v1 JSON/CORS contract for requests rejected by method guards."""

    @wraps(view)
    def checked(request, *args, **kwargs):
        result = view(request, *args, **kwargs)
        if result.status_code != 405:
            return result
        origin = request.headers.get("Origin")
        if origin and origin != ORIGIN:
            return response(request, 403, {"error": "origin_denied"})
        denied = response(request, 405, {"error": "method_not_allowed"})
        if result.has_header("Allow"):
            denied["Allow"] = result["Allow"]
        return denied

    # Legacy endpoints authenticate exclusively via an explicit bearer JWT.
    # They never accept session cookies as credentials; endpoint() also checks Origin.
    return csrf_exempt(checked)


def health(request):
    if request.method != "GET":
        return response(request, 405, {"error": "method_not_allowed"})
    return response(request, 200, {"status": "ok", "service": "hader-booking", "version": 1})


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate JSON key")
        result[key] = value
    return result


def invalid_constant(value):
    raise ValueError("nonfinite JSON")


def read_input(request, max_bytes=8192):
    if request.content_type != "application/json":
        raise ApiError(415, "unsupported_content_type")
    try:
        raw = request.body
        if len(raw) > max_bytes:
            raise ApiError(413, "request_too_large")
        data = json.loads(raw, object_pairs_hook=unique_object, parse_constant=invalid_constant)
        if not isinstance(data, dict):
            raise ValueError()
        return data
    except RequestDataTooBig:
        raise ApiError(413, "request_too_large")
    except (ValueError, UnicodeError, RecursionError):
        raise ApiError(400, "invalid_request")


def endpoint(request, operation, max_bytes=8192, provider=False):
    origin = request.headers.get("Origin")
    if origin and origin != ORIGIN:
        return response(request, 403, {"error": "origin_denied"})
    if request.method == "OPTIONS":
        return response(request, 200, {"ok": True})
    if request.method != "POST":
        return response(request, 405, {"error": "method_not_allowed"})
    token = request.headers.get("Authorization", "")
    if (
        not re.fullmatch(r"Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+", token)
        or len(token) > 8192
    ):
        return response(request, 401, {"error": "unauthorized"})
    token = token[7:]
    try:
        data = read_input(request, max_bytes)
        uid, role = (
            upstream.authenticate_provider(token) if provider else upstream.authenticate(token)
        )
        return response(request, 200, operation(token, uid, role, data))
    except ApiError as error:
        return response(request, error.status, {"error": error.code})
    except (ValueError, TypeError, KeyError, AttributeError, OverflowError):
        return response(request, 400, {"error": "invalid_request"})


@legacy_method_response
@require_http_methods(["POST", "OPTIONS"])
def create_booking(request):
    return endpoint(request, create)


@legacy_method_response
@require_http_methods(["POST", "OPTIONS"])
def decide_booking(request):
    return endpoint(request, decide)


@legacy_method_response
@require_http_methods(["POST", "OPTIONS"])
def visit_service(request):
    return endpoint(request, visit_action)


@legacy_method_response
@require_http_methods(["POST", "OPTIONS"])
def home_service_directory(request):
    return endpoint(request, home_directory)


@legacy_method_response
@require_http_methods(["POST", "OPTIONS"])
def representative_service(request):
    return endpoint(request, representative_action)


@legacy_method_response
@require_http_methods(["POST", "OPTIONS"])
def patient_history(request):
    return endpoint(request, medical_history, max_bytes=200000)


@legacy_method_response
@require_http_methods(["POST", "OPTIONS"])
def patient_records(request):
    return endpoint(request, medical_records)


@legacy_method_response
@require_http_methods(["POST", "OPTIONS"])
def emergency_service(request):
    return endpoint(request, emergency_doctor, max_bytes=16384)


@legacy_method_response
@require_http_methods(["POST", "OPTIONS"])
def patient_home_service(request):
    return endpoint(request, patient_home, max_bytes=50000)


@legacy_method_response
@require_http_methods(["POST", "OPTIONS"])
def provider_home_service(request):
    return endpoint(request, provider_home, provider=True)


@legacy_method_response
@require_http_methods(["POST", "OPTIONS"])
def read_schedules(request):
    return endpoint(request, schedules)


@legacy_method_response
@require_http_methods(["POST", "OPTIONS"])
def read_appointments(request):
    return endpoint(request, appointment_dashboard)


@legacy_method_response
@require_http_methods(["POST", "OPTIONS"])
def administrative_service(request):
    return endpoint(request, admin_action, max_bytes=50000)
