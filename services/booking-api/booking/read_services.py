"""Migration bridge for existing accounts, forwarding only the caller JWT."""

from . import upstream
from .contracts import uuid_text
from .upstream import ApiError

SCHEDULE_FIELDS = "day_of_week,start_time,end_time,is_available,unlimited_daily,max_daily_patients"


def schedules(token, uid, role, data):
    if role != "patient":
        raise ApiError(403, "forbidden")
    if set(data) != {"kind", "doctor_id"}:
        raise ValueError("invalid fields")
    kind = data["kind"]
    if kind not in ("doctor", "center"):
        raise ValueError("invalid kind")
    provider = uuid_text(data["doctor_id"])
    table, column = (
        ("doctor_schedules", "doctor_id")
        if kind == "doctor"
        else ("center_doctor_schedules", "center_doctor_id")
    )
    result = upstream.request(
        token,
        "/rest/v1/"
        + table
        + "?select="
        + SCHEDULE_FIELDS
        + "&"
        + column
        + "=eq."
        + provider
        + "&limit=101",
    )
    if (
        not isinstance(result, list)
        or len(result) > 100
        or any(
            not isinstance(row, dict) or set(row) != set(SCHEDULE_FIELDS.split(","))
            for row in result
        )
    ):
        raise ApiError(503, "upstream_unavailable")
    return {"success": True, "data": result}


def appointment_dashboard(token, uid, role, data):
    if set(data) != {"kind"} or data["kind"] not in ("doctor", "center"):
        raise ValueError("invalid fields")
    kind = data["kind"]
    if role != "doctor" and not (role == "medical_center" and kind == "center"):
        raise ApiError(403, "forbidden")
    rpc = (
        "independent_doctor_appointment_dashboard_data"
        if kind == "doctor"
        else "center_appointment_dashboard_data"
    )
    # Both catalog definitions verified: SQL predicates bind rows to auth.uid().
    result = upstream.request(token, "/rest/v1/rpc/" + rpc, "POST", {}, response_limit=4194304)
    if not isinstance(result, list) or any(not isinstance(row, dict) for row in result):
        raise ApiError(503, "upstream_unavailable")
    return {"success": True, "data": result}
