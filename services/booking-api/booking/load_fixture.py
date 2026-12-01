"""Local-only load fixture; never deployed. No network upstream or real user data."""
import os
from datetime import datetime
from zoneinfo import ZoneInfo

if os.environ.get("HADER_LOCAL_LOAD_FIXTURE") != "isolated-ci-only":
    raise RuntimeError("Local synthetic load fixture must be explicitly enabled")

from .wsgi import application
from . import upstream

def fake_auth(token):
    return "12345678-1234-1234-1234-123456789abc", "patient"

def fake_request(token, path, method="GET", payload=None, prefer=None):
    if path.endswith("/patient_api_rate_check"):
        return True
    if path.endswith("/patient_request_doctor_appointment"):
        return {"success": True}
    raise RuntimeError("Unexpected fixture request")

upstream.authenticate = fake_auth
upstream.request = fake_request
