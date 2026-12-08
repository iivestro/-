"""Explicit administrative operations; caller JWT and database authorization."""

from . import upstream
from .contracts import uuid_text
from .upstream import ApiError

FIELDS = {
    "admin_get_profile_phones": {"p_profile_ids"},
    "admin_update_profile_phone": {"p_profile_id", "p_phone"},
    "admin_set_representative_status": {"p_profile_id", "p_status"},
    "admin_renew_representative_subscription": {"p_profile_id"},
    "admin_renew_clinical_subscription": {"p_kind", "p_id"},
    "home_service_renew": {"p_provider", "p_special_fee", "p_trial"},
}


def admin_action(token, uid, role, data):
    if role != "admin":
        raise ApiError(403, "forbidden")
    if set(data) != {"action", "data"}:
        raise ValueError("invalid envelope")
    action, payload = data["action"], data["data"]
    if (
        not isinstance(action, str)
        or action not in FIELDS
        or not isinstance(payload, dict)
        or set(payload) != FIELDS[action]
    ):
        raise ValueError("invalid fields")
    payload = dict(payload)
    for key in ("p_profile_id", "p_id", "p_provider"):
        if key in payload:
            payload[key] = uuid_text(payload[key])
    if "p_profile_ids" in payload:
        ids = payload["p_profile_ids"]
        if not isinstance(ids, list) or not 1 <= len(ids) <= 500:
            raise ValueError("invalid ids")
        payload["p_profile_ids"] = [uuid_text(value) for value in ids]
    if action == "admin_update_profile_phone":
        phone = payload["p_phone"]
        if (
            not isinstance(phone, str)
            or len(phone) > 32
            or any(not (c.isdecimal() or c in "+ -()") for c in phone)
        ):
            raise ValueError("invalid phone")
    if action == "admin_set_representative_status" and payload["p_status"] not in (
        "approved",
        "rejected",
        "suspended",
    ):
        raise ValueError("invalid status")
    if action == "admin_renew_clinical_subscription" and payload["p_kind"] not in (
        "doctor",
        "medical_center",
    ):
        raise ValueError("invalid kind")
    if action == "home_service_renew" and (
        payload["p_special_fee"] is not None or payload["p_trial"] is not False
    ):
        raise ValueError("invalid renewal")
    if upstream.request(token, "/rest/v1/rpc/is_admin", "POST", {}) is not True:
        raise ApiError(403, "forbidden")
    result = upstream.request(
        token, "/rest/v1/rpc/" + action, "POST", payload, response_limit=1048576
    )
    return {"success": True, "data": result}
