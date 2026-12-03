"""Issue local synthetic sessions for the isolated read benchmark."""
import os

from django.conf import settings
from django.test import Client

from native.models import Account


count = int(os.environ.get("HADER_LOAD_SESSIONS", "120"))
if settings.DATABASES["default"]["NAME"] != "hader_stage" or not 1 <= count <= 1024:
    raise RuntimeError("A disposable staging database and a bounded number of sessions are required.")

usernames = [f"fixture-{index}" for index in range(1, count + 1)]
users = Account.objects.filter(username__in=usernames, role="patient", password="!", is_active=True).order_by("username")
if users.count() != count:
    raise RuntimeError("Load fixtures are missing or have been changed.")
for account in users:
    browser = Client()
    browser.force_login(account)
    print(browser.cookies[settings.SESSION_COOKIE_NAME].value)
