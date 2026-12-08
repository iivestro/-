"""Generate the independent HTTP contract directly from Django routes and DRF input forms."""

import re
from functools import lru_cache

from django.conf import settings
from django.http import JsonResponse
from django.urls import get_resolver
from django.views.decorators.http import require_GET
from rest_framework.permissions import AllowAny
from rest_framework.schemas.openapi import AutoSchema

from . import (
    integrity_api,
    appointments,
    care,
    directory,
    home_admin,
    operations,
    representative_registration,
    views,
)

TEXT = {"type": "string"}
UUID = {"type": "string", "format": "uuid"}
FILE = {"type": "string", "format": "binary"}


def obj(required, **properties):
    return {"type": "object", "properties": properties, "required": required.split()}


def choice(*values):
    return {"type": "string", "enum": list(values)}


FORMS = {
    "PlayChallenge.post": integrity_api.PlayChallengeForm,
    "PlayProof.post": integrity_api.PlayProofForm,
    "AccountAccess.put": home_admin.ApprovalForm,
    "Register.post": views.Registration,
    "PatientHistory.put": views.HistoryForm,
    "PatientRecords.post": views.RecordForm,
    "Slots.post": care.SlotForm,
    "Visits.post": care.VisitForm,
    "Visits.patch": care.VisitDecision,
    "Home.post": care.HomeForm,
    "Home.patch": care.ProgressForm,
    "Offers.post": care.OfferForm,
    "Tickets.post": care.TicketForm,
    "Tickets.patch": care.TextForm,
    "Invite.post": operations.InviteData,
    "Activate.post": operations.ActivationData,
    "CreateProfessional.post": operations.ProfessionalData,
    "Subscriptions.put": operations.MembershipData,
    "Locations.put": directory.Point,
    "Nearby.post": directory.Point,
    "Phones.put": directory.PhoneForm,
    "RepresentativeRenewal.post": directory.RepresentativeRenewalForm,
    "RepresentativeRegistration.post": representative_registration.RepresentativeForm,
    "ProviderAdmin.post": home_admin.ProviderForm,
    "ProviderAdmin.patch": home_admin.ApprovalForm,
}
DEVICE = {
    "oneOf": [
        obj("expo", expo=TEXT),
        obj("endpoint keys", endpoint=TEXT, keys=obj("p256dh auth", p256dh=TEXT, auth=TEXT)),
    ]
}
BODY = {
    "Session.post": obj(
        "identifier password",
        identifier=TEXT,
        password={"type": "string", "format": "password"},
        otp={"type": "string", "format": "password", "pattern": "^[0-9]{6}$"},
    ),
    "HomeFiles.post": obj("file", file=FILE),
    "RepresentativeStatus.put": obj(
        "status", status=choice("approved", "pending", "rejected", "suspended")
    ),
    "VerifyRepresentative.post": obj(
        "account_id email password token", account_id=UUID, email=TEXT, password=TEXT, token=TEXT
    ),
    "Devices.put": DEVICE,
    "Devices.delete": DEVICE,
    "Queue.patch": obj("status", status=choice("called", "completed", "cancelled")),
    "HomeDecision.post": obj(
        "status", status=choice("confirmed", "cancelled"), cancellation_reason=TEXT
    ),
    "Bookings.post": obj(
        "doctor_id kind requested_date",
        doctor_id=UUID,
        center_id=UUID,
        kind=choice("doctor", "center"),
        requested_date={"type": "string", "format": "date"},
        notes=TEXT,
    ),
    "Decide.post": obj(
        "appointment_id kind action",
        appointment_id=UUID,
        kind=choice("doctor", "center"),
        action=choice("confirm", "reschedule", "reject", "cancel", "complete"),
        appointment_at={"type": "string", "format": "date-time"},
        rejection_reason=TEXT,
        cancellation_reason=TEXT,
    ),
}


@lru_cache(maxsize=1)
def document():
    paths = {}
    mapper = AutoSchema()
    bodies = dict(BODY)
    bodies["Schedules.put"] = obj(
        "daily_limit shifts",
        daily_limit={"type": "integer", "minimum": 1, "maximum": 1000},
        shifts={
            "type": "array",
            "maxItems": 70,
            "items": mapper.map_serializer(appointments.ShiftData()),
        },
    )
    for pattern in get_resolver().url_patterns:
        route = str(pattern.pattern)
        if route == "openapi.json" or not route.startswith(
            ("v2/", "functions/", "health", "ready")
        ):
            continue
        path = "/" + re.sub(r"<\w+:(\w+)>", r"{\1}", route)
        callback = pattern.callback
        view = callback.cls(**callback.initkwargs) if hasattr(callback, "cls") else None
        name = type(view).__name__ if view else callback.__name__
        params = [
            {
                "in": "path",
                "name": key,
                "required": True,
                "schema": {"uuid": UUID, "int": {"type": "integer"}, "str": TEXT}[kind],
            }
            for kind, key in re.findall(r"<(\w+):(\w+)>", route)
        ]
        methods = view.allowed_methods if view else ["GET"]
        item = {}
        for method in methods:
            method = method.lower()
            if method in ("head", "options"):
                continue
            key = name + "." + method
            op = {
                "operationId": method + "_" + re.sub(r"[^a-zA-Z0-9]+", "_", path).strip("_"),
                "summary": method.upper() + " " + path,
                "parameters": list(params),
                "responses": {
                    "2XX": {"description": "Successful operation."},
                    "default": {
                        "description": "Request failed. Inspect the HTTP status and error detail."
                    },
                },
            }
            public = not view or AllowAny in view.permission_classes
            op["security"] = [] if public else [{"sessionCookie": []}]
            if method != "get":
                op["parameters"].append(
                    {
                        "in": "header",
                        "name": "X-CSRFToken",
                        "required": True,
                        "description": "Obtain csrfToken from GET /v2/session. Refresh it after login.",
                        "schema": TEXT,
                    }
                )
            schema = mapper.map_serializer(FORMS[key]()) if key in FORMS else bodies.get(key)
            if schema:
                multipart = name in ("PatientRecords", "HomeFiles")
                if multipart:
                    schema["properties"]["file"] = FILE
                op["requestBody"] = {
                    "required": True,
                    "content": {
                        "multipart/form-data" if multipart else "application/json": {
                            "schema": schema
                        }
                    },
                }
            if name == "Download" or (
                method == "get" and name == "HomeFiles" and "{document}" in path
            ):
                op["responses"]["2XX"]["content"] = {"application/octet-stream": {"schema": FILE}}
            if key in ("Bookings.get", "PatientRecords.get"):
                record = appointments.BookingData if name == "Bookings" else views.RecordForm
                row = mapper.map_serializer(record())
                page = obj(
                    "next previous results",
                    next={"type": "string", "nullable": True},
                    previous={"type": "string", "nullable": True},
                    results={"type": "array", "items": row},
                )
                op["responses"]["2XX"]["content"] = {"application/json": {"schema": page}}
            if key == "AdminMetrics.get":
                count = {"type": "integer", "minimum": 0}
                metrics = obj(
                    "patients booking_patients doctors bookings",
                    patients=count,
                    booking_patients=count,
                    doctors=count,
                    bookings=count,
                )
                op["responses"]["2XX"]["content"] = {"application/json": {"schema": metrics}}
            if key == "AdminTrends.get":
                count = {"type": "integer", "minimum": 0}
                day = obj(
                    "date patients doctors bookings",
                    date={"type": "string", "format": "date"},
                    patients=count,
                    doctors=count,
                    bookings=count,
                )
                trends = obj(
                    "timezone days",
                    timezone=choice("Asia/Baghdad"),
                    days={"type": "array", "minItems": 30, "maxItems": 30, "items": day},
                )
                op["responses"]["2XX"]["content"] = {"application/json": {"schema": trends}}
            if key == "ManagedClinics.get":
                clinic = obj("doctor_id doctor__full_name", doctor_id=UUID, doctor__full_name=TEXT)
                cursor = {"type": "string", "nullable": True}
                page = obj(
                    "next previous results",
                    next=cursor,
                    previous=cursor,
                    results={"type": "array", "items": clinic},
                )
                op["parameters"].append({"in": "query", "name": "cursor", "schema": TEXT})
                op["responses"]["2XX"]["content"] = {"application/json": {"schema": page}}
            if key == "Catalog.get":
                for key_name in ("q", "center", "cursor"):
                    op["parameters"].append(
                        {
                            "name": key_name,
                            "in": "query",
                            "schema": UUID if key_name == "center" else TEXT,
                        }
                    )
            item[method] = op
        paths[path] = item
    return {
        "openapi": "3.0.3",
        "info": {"title": "HADER independent API", "version": "2"},
        "paths": paths,
        "components": {
            "securitySchemes": {
                "sessionCookie": {
                    "type": "apiKey",
                    "in": "cookie",
                    "name": settings.SESSION_COOKIE_NAME,
                }
            }
        },
    }


@require_GET
def schema_view(request):
    return JsonResponse(document())
