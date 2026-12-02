"""Publish only authenticated booking-demo routes; omit medical/storage and delivery."""
import base64
import binascii
import re
from hmac import compare_digest

from django.core.cache import cache
from django.db import connection
from django.http import HttpResponse, JsonResponse
from django.shortcuts import redirect
from django.urls import path
from django.views.decorators.http import require_safe
from rest_framework.exceptions import ValidationError

from .urls import urlpatterns as native_urls
from .views import Register

PAGE_PREFIX = "stage/"
BOOKING_ROUTES = {
    "stage/<str:name>", "v2/session", "v2/catalog/<str:kind>",
    "v2/bookings", "v2/bookings/decision", "v2/queue", "v2/queue/checkin/<uuid:pk>",
    "v2/queue/<int:pk>", "v2/notifications",
}


class DemoAccess:
    def __init__(self, next_response):
        from os import environ
        self.next_response = next_response
        self.credential = ("hader-demo:" + environ["HADER_DEMO_GATE"]).encode()

    def __call__(self, request):
        if not request.is_secure() and request.path != "/health":
            return HttpResponse(status=400)
        if request.path == "/health":
            return self.next_response(request)
        scheme, _, encoded = request.headers.get("Authorization", "").partition(" ")
        try:
            permitted = (
                scheme.lower() == "basic" and len(encoded) < 1024
                and compare_digest(base64.b64decode(encoded, validate=True), self.credential)
            )
        except (binascii.Error, ValueError):
            permitted = False
        if not permitted:
            response = HttpResponse("Private HADER demo", status=401)
            response["WWW-Authenticate"] = 'Basic realm="HADER synthetic booking demo"'
        else:
            response = self.next_response(request)
        response["Cache-Control"] = "private, no-store"
        response["X-Robots-Tag"] = "noindex, nofollow"
        return response


@require_safe
def health(request):
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
        cache.get("hosted-demo-health")
    except Exception:
        return JsonResponse({"status": "unavailable"}, status=503)
    return JsonResponse({"status": "ready", "mode": "synthetic-booking-demo", "version": 2})


@require_safe
def start(request):
    return redirect("/" + PAGE_PREFIX + "patients.html")


class DemoRegister(Register):
    def post(self, request):
        phone = request.data.get("phone")
        if not isinstance(phone, str) or not re.fullmatch(r"07700000[0-9]{3}", phone):
            raise ValidationError("Use a synthetic phone number such as 07700000021.")
        return super().post(request)


urlpatterns = [path("", start), path("health", health), path("v2/patients", DemoRegister.as_view())]
urlpatterns += [entry for entry in native_urls if str(entry.pattern) in BOOKING_ROUTES]
