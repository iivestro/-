"""Existing clinical service adapters. RLS/RPC/Edge remain authoritative."""

from datetime import datetime, time, timezone
import re
from . import upstream
from .contracts import uuid_text
from .upstream import ApiError

REP_ACTIONS = {
    "book_rep_visit": ("representative", {"p_slot_id", "p_notes"}),
    "doctor_create_rep_visit_slot": ("doctor", {"p_start_time", "p_end_time", "p_capacity"}),
    "doctor_rep_appointment_details_v2": ("doctor", set()),
    "doctor_update_rep_appointment": ("doctor", {"p_appointment_id", "p_new_status", "p_visit_at"}),
}
EMERGENCY_ACTIONS = {
    "doctor_list": {"action"},
    "doctor_get": {"action", "chat_id"},
    "doctor_send": {"action", "chat_id", "message"},
    "doctor_close": {"action", "chat_id"},
}


def clean_text(value, maximum, minimum=0):
    if not isinstance(value, str) or len(value) > maximum:
        raise ValueError("invalid text")
    result = value.strip()
    if len(result) < minimum:
        raise ValueError("invalid text")
    return result


def clock(value):
    if not isinstance(value, str) or not re.fullmatch(
        r"(?:[01][0-9]|2[0-3]):[0-5][0-9](?::[0-5][0-9])?", value
    ):
        raise ValueError("invalid clock")
    return time.fromisoformat(value)


def validate_representative_payload(action, payload):
    if action == "book_rep_visit":
        payload["p_slot_id"] = uuid_text(payload["p_slot_id"])
        if payload["p_notes"] is not None:
            payload["p_notes"] = clean_text(payload["p_notes"], 500) or None
    elif action == "doctor_create_rep_visit_slot":
        capacity = payload["p_capacity"]
        if (
            clock(payload["p_start_time"]) >= clock(payload["p_end_time"])
            or type(capacity) is not int
            or not 1 <= capacity <= 30
        ):
            raise ValueError("invalid slot")
    elif action == "doctor_update_rep_appointment":
        status, visit_at = payload["p_new_status"], payload["p_visit_at"]
        payload["p_appointment_id"] = uuid_text(payload["p_appointment_id"])
        if status not in ("approved", "rejected", "completed"):
            raise ValueError("invalid status")
        if status == "approved":
            if not isinstance(visit_at, str):
                raise ValueError("invalid time")
            stamp = datetime.fromisoformat(visit_at.replace("Z", "+00:00"))
            if stamp.tzinfo is None or stamp <= datetime.now(timezone.utc):
                raise ValueError("invalid time")
        elif visit_at is not None:
            raise ValueError("unexpected time")


def validate_representative_result(action, result):
    if action == "doctor_rep_appointment_details_v2" and (
        not isinstance(result, list) or any(not isinstance(r, dict) for r in result)
    ):
        raise ApiError(503, "upstream_unavailable")
    if action == "doctor_update_rep_appointment" and type(result) is not bool:
        raise ApiError(503, "upstream_unavailable")
    if action == "book_rep_visit":
        try:
            uuid_text(result)
        except (ValueError, TypeError, AttributeError):
            raise ApiError(503, "upstream_unavailable")


def representative_action(token, _unused_uid, role, data):
    if set(data) != {"action", "data"}:
        raise ValueError("invalid envelope")
    action, payload = data["action"], data["data"]
    if not isinstance(action, str) or action not in REP_ACTIONS or not isinstance(payload, dict):
        raise ValueError("invalid action")
    allowed_role, fields = REP_ACTIONS[action]
    if role != allowed_role:
        raise ApiError(403, "forbidden")
    if set(payload) != fields:
        raise ValueError("invalid fields")
    payload = dict(payload)
    validate_representative_payload(action, payload)
    result = upstream.request(token, "/rest/v1/rpc/" + action, "POST", payload)
    validate_representative_result(action, result)
    return {"success": True, "data": result}


def medical_history(token, uid, role, data):
    if role != "patient":
        raise ApiError(403, "forbidden")
    uid = uuid_text(uid)
    if data.get("action") == "read" and set(data) == {"action"}:
        result = upstream.request(
            token,
            "/rest/v1/patient_medical_history?select=chronic_conditions,current_complaints,updated_at&patient_id=eq."
            + uid,
            response_limit=200000,
        )
        if (
            not isinstance(result, list)
            or len(result) > 1
            or any(not isinstance(r, dict) for r in result)
        ):
            raise ApiError(503, "upstream_unavailable")
        return {"success": True, "data": result[0] if result else None}
    if data.get("action") == "save" and set(data) == {
        "action",
        "chronic_conditions",
        "current_complaints",
    }:
        upstream.request(
            token,
            "/rest/v1/patient_medical_history?on_conflict=patient_id",
            "POST",
            {
                "patient_id": uid,
                "chronic_conditions": clean_text(data["chronic_conditions"], 8000),
                "current_complaints": clean_text(data["current_complaints"], 8000),
                "updated_at": datetime.now(timezone.utc).isoformat(),
            },
            prefer="resolution=merge-duplicates,return=minimal",
        )
        return {"success": True, "data": None}
    raise ValueError("invalid action")


def medical_records(token, uid, role, data):
    if role != "patient":
        raise ApiError(403, "forbidden")
    if set(data) != {"page"} or type(data["page"]) is not int or not 0 <= data["page"] <= 10000:
        raise ValueError("invalid page")
    uid = uuid_text(uid)
    result = upstream.request(
        token,
        "/rest/v1/patient_medical_records?select=id,title,record_date,file_name,file_path,mime_type,file_size,created_at"
        + "&patient_id=eq."
        + uid
        + "&order=record_date.desc,created_at.desc,id.asc&limit=51&offset="
        + str(data["page"] * 50),
        response_limit=524288,
    )
    if (
        not isinstance(result, list)
        or len(result) > 51
        or any(
            not isinstance(r, dict)
            or not isinstance(r.get("file_path"), str)
            or not r["file_path"].startswith(uid + "/")
            for r in result
        )
    ):
        raise ApiError(503, "upstream_unavailable")
    return {"success": True, "data": {"rows": result[:50], "hasMore": len(result) > 50}}


def emergency_doctor(token, uid, role, data):
    if role != "emergency_doctor":
        raise ApiError(403, "forbidden")
    action = data.get("action")
    if (
        not isinstance(action, str)
        or action not in EMERGENCY_ACTIONS
        or set(data) != EMERGENCY_ACTIONS[action]
    ):
        raise ValueError("invalid action")
    payload = {"action": action}
    if "chat_id" in data:
        payload["chat_id"] = uuid_text(data["chat_id"])
    if action == "doctor_send":
        payload["message"] = clean_text(data["message"], 2000, 1)
    result = upstream.request(
        token, "/functions/v1/emergency-chat", "POST", payload, response_limit=4194304
    )
    if not isinstance(result, dict) or result.get("error"):
        raise ApiError(503, "upstream_unavailable")
    if action == "doctor_list" and not isinstance(result.get("chats"), list):
        raise ApiError(503, "upstream_unavailable")
    if action == "doctor_get" and (
        not isinstance(result.get("chat"), dict) or not isinstance(result.get("messages"), list)
    ):
        raise ApiError(503, "upstream_unavailable")
    if action in ("doctor_send", "doctor_close") and result.get("success") is not True:
        raise ApiError(503, "upstream_unavailable")
    return {"success": True, "data": result}
