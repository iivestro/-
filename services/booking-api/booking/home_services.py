"""Home care API: explicit operations, validated data, caller-scoped database RPCs."""

from datetime import datetime, timedelta
from math import isfinite
import os
import re
from . import upstream
from .contracts import uuid_text, BAGHDAD
from .clinical_services import clean_text
from .upstream import ApiError

PATIENT_ACTIONS = {
    "home_service_book_location": {
        "p_provider",
        "p_description",
        "p_lat",
        "p_lon",
        "p_address",
        "p_contact_phone",
    },
    "home_service_accept": {"p_request", "p_lat", "p_lon"},
    "home_service_accept_saved": {"p_request"},
    "home_service_patient_queue_positions": set(),
}
PROVIDER_ACTIONS = {
    "home_service_progress": {"p_request", "p_status", "p_price", "p_time"},
    "home_service_provider_requests_v2": set(),
    "home_service_publish_results": {"p_request"},
}
# Catalog inspection on Dec 1, 2026 found these production contracts absent/different
# in staging. Fail closed until staging database parity is verified.
PRODUCTION_CONTRACTS = frozenset(
    (
        "home_service_book_location",
        "home_service_patient_queue_positions",
        "home_service_provider_requests_v2",
        "home_service_progress",
    )
)


def coordinates(lat, lon, optional=False):
    if optional and lat is None and lon is None:
        return None, None
    for value, maximum in ((lat, 90), (lon, 180)):
        if (
            type(value) not in (int, float)
            or not -maximum <= value <= maximum
            or not isfinite(value)
        ):
            raise ValueError("invalid coordinates")
    return lat, lon


def envelope(data, allowed):
    if set(data) != {"action", "data"}:
        raise ValueError("invalid envelope")
    action, payload = data["action"], data["data"]
    if (
        not isinstance(action, str)
        or action not in allowed
        or not isinstance(payload, dict)
        or set(payload) != allowed[action]
    ):
        raise ValueError("invalid action or fields")
    return action, dict(payload)


def arrival(value):
    if not isinstance(value, str) or len(value) > 64:
        raise ValueError("invalid arrival")
    now = datetime.now(BAGHDAD)
    if re.fullmatch(r"(?:[01][0-9]|2[0-3]):[0-5][0-9](?::[0-5][0-9])?", value):
        value = now.date().isoformat() + "T" + value + "+03:00"
    stamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if stamp.tzinfo is None:
        raise ValueError("time zone required")
    local = stamp.astimezone(BAGHDAD)
    if local.date() not in (now.date(), now.date() + timedelta(days=1)) or local <= now:
        raise ValueError("invalid arrival")
    return stamp.isoformat()


def invoke(token, action, payload):
    if action in PRODUCTION_CONTRACTS and os.environ.get("HADER_ENVIRONMENT") != "production":
        raise ApiError(503, "schema_parity_required")
    result = upstream.request(
        token, "/rest/v1/rpc/" + action, "POST", payload, response_limit=1048576
    )
    if action in ("home_service_patient_queue_positions", "home_service_provider_requests_v2"):
        if not isinstance(result, list) or any(not isinstance(row, dict) for row in result):
            raise ApiError(503, "upstream_unavailable")
    elif action == "home_service_book_location":
        try:
            uuid_text(result)
        except (TypeError, ValueError, AttributeError):
            raise ApiError(503, "upstream_unavailable")
    return {"success": True, "data": result}


def patient_home(token, uid, role, data):
    if role != "patient":
        raise ApiError(403, "forbidden")
    action, payload = envelope(data, PATIENT_ACTIONS)
    if "p_request" in payload:
        payload["p_request"] = uuid_text(payload["p_request"])
    if action == "home_service_book_location":
        payload["p_provider"] = uuid_text(payload["p_provider"])
        payload["p_description"] = clean_text(payload["p_description"], 4000, 1)
        payload["p_address"] = clean_text(payload["p_address"], 500)
        phone = payload["p_contact_phone"]
        if not isinstance(phone, str) or not re.fullmatch(r"07[0-9]{9}", phone):
            raise ValueError("invalid phone")
        lat, lon = coordinates(payload["p_lat"], payload["p_lon"], optional=True)
        if lat is None and not payload["p_address"]:
            raise ValueError("location required")
    elif action == "home_service_accept":
        coordinates(payload["p_lat"], payload["p_lon"])
    return invoke(token, action, payload)


def provider_home(token, uid, role, data):
    if role not in ("staff", "home_service_provider"):
        raise ApiError(403, "forbidden")
    action, payload = envelope(data, PROVIDER_ACTIONS)
    # Profile approval and provider approval are independent in the legacy model.
    # A dedicated authentication function checks both, without changing other roles.
    if "p_request" in payload:
        payload["p_request"] = uuid_text(payload["p_request"])
    if action == "home_service_progress":
        status, price, visit = payload["p_status"], payload["p_price"], payload["p_time"]
        if status == "quoted":
            if type(price) is not int or not 0 <= price <= 2147483647:
                raise ValueError("invalid price")
            payload["p_time"] = arrival(visit)
        elif (
            status not in ("en_route", "arrived", "completed")
            or price is not None
            or visit is not None
        ):
            raise ValueError("invalid transition")
    return invoke(token, action, payload)
