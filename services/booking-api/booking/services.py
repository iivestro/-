"""Booking use cases; transport-independent, caller JWT retained for RLS."""

from . import upstream
from .contracts import BookingRequest, BookingDecision
from .upstream import ApiError


def create(token: str, uid: str, role: str, data: dict) -> dict:
    if role != "patient":
        raise ApiError(403, "forbidden")
    booking = BookingRequest.parse(data)
    if upstream.request(token, "/rest/v1/rpc/patient_api_rate_check", "POST", {}) is not True:
        raise ApiError(429, "rate_limited")
    if booking.kind == "doctor":
        result = upstream.request(
            token,
            "/rest/v1/rpc/patient_request_doctor_appointment",
            "POST",
            {
                "p_doctor_id": booking.doctor_id,
                "p_requested_date": booking.day.isoformat(),
                "p_notes": booking.notes,
            },
        )
        if not isinstance(result, dict) or result.get("success") is not True:
            raise ApiError(409, "booking_rejected")
    else:
        upstream.request(
            token,
            "/rest/v1/center_appointments",
            "POST",
            {
                "patient_id": uid,
                "center_id": booking.center_id,
                "center_doctor_id": booking.doctor_id,
                "requested_date": booking.day.isoformat(),
                "appointment_at": None,
                "status": "pending",
                "notes": booking.notes,
            },
            prefer="return=minimal",
        )
    return {"success": True, "status": "pending"}


def decide(token: str, uid: str, role: str, data: dict) -> dict:
    # Authorize before time validation; database RPC additionally enforces ownership.
    action, kind = data.get("action"), data.get("kind")
    if kind not in ("doctor", "center") or action not in (
        "confirm",
        "reject",
        "reschedule",
        "complete",
        "cancel",
    ):
        raise ValueError("invalid action")
    if (action == "cancel" and role != "patient") or (
        action != "cancel" and role not in ("doctor", "medical_center")
    ):
        raise ApiError(403, "forbidden")
    if role == "medical_center" and kind != "center":
        raise ApiError(403, "forbidden")
    decision = BookingDecision.parse(data)
    result = upstream.request(
        token,
        "/rest/v1/rpc/"
        + (
            "doctor_decide_appointment"
            if decision.kind == "doctor"
            else "center_decide_appointment"
        ),
        "POST",
        {
            "p_appointment_id": decision.appointment_id,
            "p_action": decision.action,
            "p_appointment_at": decision.appointment_at,
            "p_rejection_reason": decision.rejection_reason,
        },
    )
    if not isinstance(result, dict) or result.get("success") is not True:
        raise ApiError(409, "booking_rejected")
    return {"success": True}
