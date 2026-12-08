"""Run inside the staging API; exercise an invitation through the configured SMTP transport."""

from urllib.request import urlopen
import json
from time import sleep
from django.conf import settings
from django.test import Client
from native.models import Account

assert settings.EMAIL_HOST == "mail" and settings.EMAIL_PORT == 1025
client = Client(HTTP_HOST="localhost")
operator = Account.objects.create_user("mail-fixture", role="admin")
client.force_login(operator)
target = "invite-fixture@example.invalid"
res = client.post(
    "/v2/admin/invitations",
    {
        "email": target,
        "role": "representative",
        "full_name": "Test Representative",
        "governorate": "Najaf",
    },
    content_type="application/json",
)
assert res.status_code == 201, res.status_code
for attempt in range(20):
    rows = json.load(urlopen("http://mail:8025/api/v1/messages", timeout=3)).get("messages", [])
    found = [r for r in rows if any(address["Address"] == target for address in r["To"])]
    if found:
        break
    sleep(0.5)
assert found, "Invitation did not reach isolated SMTP mailbox"
message = json.load(urlopen("http://mail:8025/api/v1/message/" + found[0]["ID"], timeout=3))
code = message["Text"].strip().split()[-1].rstrip(".")
client.logout()
res = client.post(
    "/v2/activate",
    {"account_id": res.json()["id"], "token": code, "password": "Synthetic-mail-invitation-410"},
    content_type="application/json",
)
assert res.status_code == 204, res.status_code
