"""Forward the user's JWT, never a privileged database credential."""
import base64
import json
import os
import re
import ssl
from uuid import UUID
from urllib.error import HTTPError, URLError
from urllib.request import Request, build_opener, HTTPRedirectHandler, HTTPSHandler


class ApiError(Exception):
    def __init__(self, status, code):
        self.status, self.code = status, code


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def config():
    url = os.environ.get("HADER_SUPABASE_URL", "")
    key = os.environ.get("HADER_SUPABASE_PUBLIC_KEY", "")
    expected = {"staging": "https://sfaatbfiwwbvobpvhwxo.supabase.co",
                "production": "https://oejkeqlqkwdfropylxsv.supabase.co"}
    if url != expected.get(os.environ.get("HADER_ENVIRONMENT")):
        raise ApiError(503, "configuration_error")
    # Legacy anon JWTs are accepted; privileged or malformed keys are not.
    if not key.startswith("sb_publishable_"):
        try:
            payload = key.split(".")[1]
            claims = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
            if claims.get("role") != "anon":
                raise ValueError()
        except (ValueError, IndexError, TypeError, AttributeError):
            raise ApiError(503, "configuration_error")
    return url, key


def request(token, path, method="GET", payload=None, prefer=None, response_limit=65536):
    url, key = config()
    headers = {"apikey": key, "Authorization": "Bearer " + token,
               "Accept": "application/json", "Content-Type": "application/json"}
    if prefer:
        headers["Prefer"] = prefer
    body = json.dumps(payload).encode("utf-8") if payload is not None else None
    if not re.fullmatch(
        r"/(?:auth|rest|functions)/v1/[A-Za-z0-9_-]+(?:/[A-Za-z0-9_-]+)*(?:\?[^#\s]*)?",
        path,
    ):
        raise ApiError(400, "invalid_upstream_path")
    if method not in ("GET", "POST", "PATCH", "PUT", "DELETE"):
        raise ApiError(400, "invalid_upstream_method")
    context = ssl.create_default_context(ssl.Purpose.SERVER_AUTH)
    try:
        opener = build_opener(NoRedirect(), HTTPSHandler(context=context))
        upstream_request = Request(url + path, data=body, headers=headers, method=method)
        with opener.open(upstream_request, timeout=8) as result:
            raw = result.read(response_limit + 1)
            if len(raw) > response_limit:
                raise ApiError(503, "upstream_unavailable")
            return json.loads(raw) if raw else None
    except HTTPError as error:
        if error.code in (401, 403):
            raise ApiError(error.code, "unauthorized" if error.code == 401 else "forbidden")
        if error.code in (400, 409, 422):
            raise ApiError(409, "booking_rejected")
        if error.code == 429:
            raise ApiError(429, "rate_limited")
        raise ApiError(503, "upstream_unavailable")
    except (URLError, TimeoutError, OSError, ValueError):
        raise ApiError(503, "upstream_unavailable")


def verified_profile(token):
    user = request(token, "/auth/v1/user")
    try:
        uid = user["id"]
        if not isinstance(uid, str) or not re.fullmatch(r"[0-9a-fA-F-]{36}", uid):
            raise ValueError()
        uid = str(UUID(uid))
    except (KeyError, TypeError, ValueError):
        raise ApiError(401, "unauthorized")
    profiles = request(token, "/rest/v1/profiles?select=role,approval_status&id=eq." + uid)
    if not isinstance(profiles, list) or len(profiles) != 1 or not isinstance(profiles[0], dict) or not isinstance(profiles[0].get("role"), str):
        raise ApiError(403, "forbidden")
    return uid, profiles[0]


def authenticate(token):
    uid, profile = verified_profile(token)
    if profile.get("approval_status") != "approved":
        raise ApiError(403, "forbidden")
    return uid, profile["role"]


def authenticate_provider(token):
    uid, profile = verified_profile(token)
    if profile.get("role") not in ("staff", "home_service_provider") or profile.get("approval_status") not in ("pending", "approved"):
        raise ApiError(403, "forbidden")
    providers = request(token, "/rest/v1/home_service_providers?select=account_id,approved&account_id=eq." + uid)
    if not isinstance(providers, list) or len(providers) != 1 or not isinstance(providers[0], dict) or providers[0].get("approved") is not True or providers[0].get("account_id") != uid:
        raise ApiError(403, "forbidden")
    return uid, profile["role"]

