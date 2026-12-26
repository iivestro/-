"""Run inside the staging API; exercise an invitation through the configured SMTP transport."""
from http.client import HTTPConnection
import re
import json
from time import sleep
from django.conf import settings
from django.test import Client
from native.models import Account

def mail_json(path):
    connection = HTTPConnection("mail", 8025, timeout=3)
    try:
        connection.request("GET", path)
        response = connection.getresponse()
        if response.status != 200:
            raise RuntimeError("Unexpected Mailpit response")
        return json.load(response)
    finally:
        connection.close()


if settings.EMAIL_HOST != "mail" or settings.EMAIL_PORT != 1025:
    raise RuntimeError("Expected isolated SMTP environment")
client = Client(HTTP_HOST="localhost")
operator = Account.objects.create_user("mail-fixture", role="admin")
client.force_login(operator)
target = "invite-fixture@example.invalid"
res = client.post("/v2/admin/invitations", {"email": target, "role": "representative",
    "full_name": "Test Representative", "governorate": "Najaf"}, content_type="application/json")
assert res.status_code == 201, res.status_code
for attempt in range(20):
    rows = mail_json("/api/v1/messages").get("messages", [])
    found = [r for r in rows if any(address["Address"] == target for address in r["To"])]
    if found:
        break
    sleep(0.5)
assert found, "Invitation did not reach isolated SMTP mailbox"
message_id = found[0]["ID"]
if not isinstance(message_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", message_id):
    raise ValueError("Invalid Mailpit message identifier")
message = mail_json("/api/v1/message/" + message_id)
code = message["Text"].strip().split()[-1].rstrip(".")
client.logout()
res = client.post("/v2/activate", {"account_id": res.json()["id"], "token": code,
                  "password": "Synthetic-mail-invitation-410"}, content_type="application/json")
assert res.status_code == 204, res.status_code
