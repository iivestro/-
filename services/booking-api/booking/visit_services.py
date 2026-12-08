"""Existing visit and home-service use cases behind a fixed, caller-scoped API."""

from math import isfinite
from . import upstream
from .contracts import uuid_text
from .upstream import ApiError

PROVIDERS = frozenset(("doctor", "medical_center"))
PATIENT = frozenset(("patient",))
ADMIN = frozenset(("admin",))
# None denotes any approved account, exactly as the existing database RPC.
ACTIONS = {
    "support_list": (None, {}),
    "support_create": (None, {"subject": "subject", "body": "body"}),
    "support_reply": (ADMIN, {"id": "uuid", "reply": "reply"}),
    "queue_bookings": (PROVIDERS, {}),
    "queue_checkin": (PROVIDERS, {"booking_id": "uuid", "kind": "kind"}),
    "queue_my": (PATIENT, {}),
    "queue_provider": (PROVIDERS, {}),
    "queue_update": (PROVIDERS, {"id": "uuid", "state": "state"}),
    "nearby": (PATIENT, {"latitude": "latitude", "longitude": "longitude"}),
    "geo_set": (
        ADMIN,
        {"kind": "kind", "provider_id": "uuid", "latitude": "latitude", "longitude": "longitude"},
    ),
    "geo_providers": (ADMIN, {}),
    "visit_reminders": (PATIENT, {}),
    "visit_notifications": (None, {}),
}
WRITES = frozenset(("support_create", "support_reply", "queue_checkin", "queue_update", "geo_set"))


def validate(field, value):
    if field == "uuid":
        return uuid_text(value)
    if field in ("subject", "body", "reply"):
        low, high = {"subject": (3, 120), "body": (3, 2000), "reply": (1, 2000)}[field]
        if not isinstance(value, str) or not low <= len(value.strip()) <= high:
            raise ValueError("invalid text")
        return value.strip()
    if field in ("latitude", "longitude"):
        maximum = 90 if field == "latitude" else 180
        if (
            type(value) not in (int, float)
            or not -maximum <= value <= maximum
            or not isfinite(value)
        ):
            raise ValueError("invalid coordinate")
        return value
    allowed = {"kind": ("doctor", "center"), "state": ("called", "completed", "cancelled")}
    if value not in allowed[field]:
        raise ValueError("invalid choice")
    return value


def visit_action(token, uid, role, data):
    if set(data) != {"action", "data"}:
        raise ValueError("invalid envelope")
    action, payload = data["action"], data["data"]
    if not isinstance(action, str) or action not in ACTIONS or not isinstance(payload, dict):
        raise ValueError("invalid action")
    roles, fields = ACTIONS[action]
    if roles is not None and role not in roles:
        raise ApiError(403, "forbidden")
    if set(payload) != set(fields):
        raise ValueError("invalid fields")
    validated = {key: validate(field, payload[key]) for key, field in fields.items()}
    if action == "queue_checkin" and validated["kind"] != (
        "doctor" if role == "doctor" else "center"
    ):
        raise ApiError(403, "forbidden")
    # The RPC still validates session, ownership, enabled features and concurrency.
    result = upstream.request(
        token,
        "/rest/v1/rpc/patient_visit_action",
        "POST",
        {"p_action": action, "p_data": validated},
    )
    if action in WRITES:
        if not isinstance(result, dict):
            raise ApiError(503, "upstream_unavailable")
    elif not isinstance(result, list) or any(not isinstance(row, dict) for row in result):
        raise ApiError(503, "upstream_unavailable")
    return {"success": True, "data": result}


def home_directory(token, uid, role, data):
    if role != "patient":
        raise ApiError(403, "forbidden")
    if data:
        raise ValueError("invalid fields")
    result = upstream.request(token, "/rest/v1/rpc/home_service_directory", "POST", {})
    if not isinstance(result, list) or any(not isinstance(row, dict) for row in result):
        raise ApiError(503, "upstream_unavailable")
    # Only fields already consumed by the current patient directory.
    return {
        "success": True,
        "data": [
            {key: row.get(key) for key in ("id", "kind", "gender", "display_name", "governorate")}
            for row in result
        ],
    }
