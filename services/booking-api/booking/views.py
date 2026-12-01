import json
import re
from datetime import date, datetime, timedelta
from uuid import UUID
from zoneinfo import ZoneInfo
from django.http import JsonResponse
from django.core.exceptions import RequestDataTooBig
from . import upstream
from .upstream import ApiError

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


def health(request):
    if request.method != "GET":
        return response(request, 405, {"error": "method_not_allowed"})
    return response(request, 200, {"status": "ok", "service": "hader-booking", "version": 1})


def uuid(value):
    if not isinstance(value, str):
        raise ValueError()
    return str(UUID(value))


def read_input(request):
    if request.content_type != "application/json":
        raise ApiError(415, "unsupported_content_type")
    try:
        raw = request.body
        if len(raw) > 8192:
            raise ApiError(413, "request_too_large")
        data = json.loads(raw)
        if not isinstance(data, dict):
            raise ValueError()
        return data
    except RequestDataTooBig:
        raise ApiError(413, "request_too_large")
    except (ValueError, UnicodeError):
        raise ApiError(400, "invalid_request")


def endpoint(request, operation):
    origin = request.headers.get("Origin")
    if origin and origin != ORIGIN:
        return response(request, 403, {"error": "origin_denied"})
    if request.method == "OPTIONS":
        return response(request, 200, {"ok": True})
    if request.method != "POST":
        return response(request, 405, {"error": "method_not_allowed"})
    token = request.headers.get("Authorization", "")
    if not re.fullmatch(r"Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+", token) or len(token) > 8192:
        return response(request, 401, {"error": "unauthorized"})
    token = token[7:]
    try:
        data = read_input(request)
        uid, role = upstream.authenticate(token)
        return response(request, 200, operation(token, uid, role, data))
    except ApiError as error:
        return response(request, error.status, {"error": error.code})
    except (ValueError, TypeError, KeyError, AttributeError, OverflowError):
        return response(request, 400, {"error": "invalid_request"})


def create(token, uid, role, data):
    if role != "patient":
        raise ApiError(403, "forbidden")
    if set(data) - {"kind", "doctor_id", "center_id", "requested_date", "notes"}:
        raise ValueError()
    kind = data["kind"]
    doctor = uuid(data["doctor_id"])
    day = date.fromisoformat(data["requested_date"])
    today = datetime.now(ZoneInfo("Asia/Baghdad")).date()
    if day not in (today, today + timedelta(days=1)):
        raise ValueError()
    notes = data.get("notes") or ""
    if not isinstance(notes, str) or len(notes) > 1000:
        raise ValueError()
    notes = notes.strip() or None
    if upstream.request(token, "/rest/v1/rpc/patient_api_rate_check", "POST", {}) is not True:
        raise ApiError(429, "rate_limited")
    if kind == "doctor":
        if "center_id" in data:
            raise ValueError()
        result = upstream.request(token, "/rest/v1/rpc/patient_request_doctor_appointment", "POST",
                                  {"p_doctor_id": doctor, "p_requested_date": day.isoformat(), "p_notes": notes})
        if not isinstance(result, dict) or result.get("success") is not True:
            raise ApiError(409, "booking_rejected")
    elif kind == "center":
        center = uuid(data["center_id"])
        upstream.request(token, "/rest/v1/center_appointments", "POST",
                         {"patient_id": uid, "center_id": center, "center_doctor_id": doctor,
                          "requested_date": day.isoformat(), "appointment_at": None,
                          "status": "pending", "notes": notes}, prefer="return=minimal")
    else:
        raise ValueError()
    return {"success": True, "status": "pending"}


def decide(token, uid, role, data):
    if set(data) - {"kind", "appointment_id", "action", "appointment_at", "rejection_reason"}:
        raise ValueError()
    kind, action = data["kind"], data["action"]
    if kind not in ("doctor", "center") or action not in ("confirm", "reject", "reschedule", "complete", "cancel"):
        raise ValueError()
    if (action == "cancel" and role != "patient") or (action != "cancel" and role not in ("doctor", "medical_center")):
        raise ApiError(403, "forbidden")
    if role == "medical_center" and kind != "center":
        raise ApiError(403, "forbidden")
    appointment = uuid(data["appointment_id"])
    at = data.get("appointment_at")
    reason = data.get("rejection_reason")
    if action in ("confirm", "reschedule"):
        if not isinstance(at, str):
            raise ValueError()
        stamp = datetime.fromisoformat(at.replace("Z", "+00:00"))
        if stamp.tzinfo is None or stamp <= datetime.now(ZoneInfo("Asia/Baghdad")):
            raise ValueError()
        at = stamp.isoformat()
    elif at is not None:
        raise ValueError()
    if action == "reject":
        if not isinstance(reason, str) or not reason.strip() or len(reason) > 1000:
            raise ValueError()
        reason = reason.strip()
    elif reason is not None:
        raise ValueError()
    result = upstream.request(token, "/rest/v1/rpc/" + ("doctor_decide_appointment" if kind == "doctor" else "center_decide_appointment"),
                              "POST", {"p_appointment_id": appointment, "p_action": action,
                                       "p_appointment_at": at, "p_rejection_reason": reason})
    if not isinstance(result, dict) or result.get("success") is not True:
        raise ApiError(409, "booking_rejected")
    return {"success": True}


def create_booking(request):
    return endpoint(request, create)


def decide_booking(request):
    return endpoint(request, decide)
