import json
from datetime import datetime
from urllib.parse import parse_qs, urlsplit
from uuid import UUID

from django.conf import settings
from django.contrib.auth import authenticate, logout
from django.http import Http404, HttpResponseForbidden
from django.shortcuts import redirect, render
from django.test.client import RequestFactory
from django.urls import reverse
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_protect, ensure_csrf_cookie
from django.views.decorators.http import require_http_methods

from booking.contracts import BAGHDAD
from .retired_services import archive_emergency_enabled
from . import appointments, care, directory, operations, views
from .admin_mfa import complete_login
from .permissions import CurrentMembership
from .portal_features import CLINICIANS, FEATURES, MESSAGES, ROLE_LABELS
from .portrait_portal import AdminLoginThrottle
from .views import identifier


ALIASES = {
    "patients.html": "patient", "doctor.html": "doctor", "medical-center.html": "medical_center",
    "admin.html": "admin",
}


def screen(request, status=200, *, template="portal.html", **context):
    response = render(request, template, context, status=status)
    response["Content-Security-Policy"] = (
        "default-src 'none'; script-src 'none'; img-src 'self'; style-src 'self'; "
        "form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
    )
    response["Referrer-Policy"] = "same-origin"
    response["X-Frame-Options"] = "DENY"
    return response


def api_call(request, view, method, data=None, **kwargs):
    # Use the existing API authentication, permissions, throttles and validators for HTML too.
    meta = {key: request.META[key] for key in ("REMOTE_ADDR", "HTTP_X_FORWARDED_FOR",
            "HTTP_ORIGIN", "HTTP_REFERER", "HTTP_X_FORWARDED_PROTO") if key in request.META}
    meta["HTTP_HOST"] = request.get_host()
    if method == "POST" and request.FILES:
        return view.as_view()(request, **kwargs)
    if request.method == "POST":
        meta["HTTP_X_CSRFTOKEN"] = request.POST.get("csrfmiddlewaretoken", "")
    factory = RequestFactory()
    if method == "GET":
        data = {key: request.GET[key] for key in ("cursor", "q", "center", "kind", "status") if key in request.GET}
        inner = factory.get(request.path, data=data, secure=request.is_secure(), **meta)
    else:
        inner = factory.generic(method, request.path, data=json.dumps(data or {}),
                                content_type="application/json", secure=request.is_secure(), **meta)
    inner.COOKIES = request.COOKIES
    inner.session = request.session
    inner.user = request.user
    return view.as_view()(inner, **kwargs)


def menu(role):
    return [(key, feature.label) for key, feature in FEATURES.items()
            if role in feature.roles and (key != "emergency" or archive_emergency_enabled())]


def matches_portal(role, expected):
    return expected is None or role == expected or (expected == "doctor" and role == "center_doctor")


def login_page(request, expected=None):
    admin_mfa = settings.HADER_ADMIN_MFA_REQUIRED and expected in (None, "admin")
    title = ROLE_LABELS.get(expected, "بوابات حاضر")
    login_context = {"title": title, "admin_mfa": admin_mfa, "signup": expected or "patient",
                     "show_portal_links": expected is None}
    if request.method == "POST":
        if not AdminLoginThrottle().allow_request(request, None):
            return screen(request, 429, error="محاولات دخول كثيرة. حاول بعد دقيقة.", **login_context)
        name, password = request.POST.get("identifier", "").strip(), request.POST.get("password", "")
        account = authenticate(request, username=identifier(name), password=password) if (
            0 < len(name) <= 150 and 0 < len(password) <= 128) else None
        if account and matches_portal(account.role, expected) and complete_login(request, account, request.POST.get("otp")):
            return redirect("portal-start")
        return screen(request, 403, error="تعذر الدخول إلى البوابة بهذا الحساب.", **login_context)
    return screen(request, notice=request.session.pop("portal_registration_message", ""), **login_context)


def record_id(value, uuid=False):
    if uuid:
        return UUID(value)
    number = int(value)
    if 0 < number < 2**63:
        return number
    raise ValueError


def action_for(action, idx, role, row=None):
    if role not in action.roles:
        return None
    hidden = {}
    if row is not None:
        state = row.get("is_read") if action.view is operations.Inbox else row.get("status")
        if action.when and state not in action.when:
            return None
        if action.pk_field:
            hidden["record"] = row[action.pk_field]
        if action.view is appointments.Bookings:
            hidden.update(doctor_id=row["doctor_id"], center_id=row.get("center_id") or "")
        elif action.view is appointments.Decide:
            hidden.update(appointment_id=row["id"], kind=row["kind"])
        elif action.view is care.Visits and action.method == "POST":
            hidden["slot"] = row["id"]
        elif action.view is care.Home and action.method == "POST":
            hidden["provider"] = row["account_id"]
    return {"index": idx, "label": action.label, "fields": action.fields, "hidden": hidden,
            "has_file": any(field.kind == "file" for field in action.fields)}


def submit(request, feature, chat):
    try:
        index = int(request.POST["operation"])
        actions = feature.actions + feature.row_actions
        if not 0 <= index < len(actions):
            raise ValueError
        action = actions[index]
        if request.user.role not in action.roles:
            return 403
        params = {"pk":chat} if chat is not None else {}
        if action.pk_field:
            uuid = action.pk_field == "account_id" or (action.view is operations.Queue and action.method == "POST")
            params["pk"] = record_id(request.POST["record"], uuid=uuid)
        payload = dict(action.values)
        for field in action.fields:
            value = request.POST.get(field.name, "")
            if value or feature.view is views.PatientHistory:
                if field.kind == "datetime-local":
                    value = datetime.fromisoformat(value).replace(tzinfo=BAGHDAD).isoformat()
                payload[field.name] = value
        if action.view is appointments.Bookings:
            payload.update(doctor_id=str(UUID(request.POST["doctor_id"])), kind="doctor")
            if request.POST.get("center_id"):
                payload.update(center_id=str(UUID(request.POST["center_id"])), kind="center")
        elif action.view is appointments.Decide:
            payload.update(appointment_id=request.POST["appointment_id"], kind=request.POST["kind"])
        elif action.view is care.Visits and action.method == "POST":
            payload["slot"] = record_id(request.POST["slot"])
        elif action.view is care.Home and action.method == "POST":
            payload["provider"] = str(UUID(request.POST["provider"]))
    except (KeyError, ValueError, OverflowError):
        return 400
    return api_call(request, action.view, action.method, payload, **params).status_code


@never_cache
@ensure_csrf_cookie
@require_http_methods(["GET", "POST"])
def start(request):
    # The public homepage keeps the original design. A signed-in visitor stays
    # in the same database-backed role workspace. No static-host fallback.
    if not settings.HADER_MOBILE_ADMIN_ONLY and request.method == "GET" and not request.user.is_authenticated:
        from .visit_portal import landing
        return landing(request)
    return portal(request)


@never_cache
@csrf_protect
@require_http_methods(["GET", "POST"])
def portal(request, item=None, alias=None, chat=None):
    role = request.user.role if request.user.is_authenticated else None
    expected = "admin" if settings.HADER_MOBILE_ADMIN_ONLY else ALIASES.get(alias)
    if not role:
        return login_page(request, expected)
    if request.method == "POST" and request.POST.get("operation") == "logout":
        logout(request)
        return redirect("portal-start")
    if not matches_portal(role, expected):
        return HttpResponseForbidden()
    context = {"active": True, "menu": menu(role), "title": ROLE_LABELS[role], "admin": role == "admin", "show_clinic_schedule": role in CLINICIANS,
               "mobile_admin_only": settings.HADER_MOBILE_ADMIN_ONLY}
    if item is None and chat is None:
        if role == "admin":
            from .admin_dashboard import overview
            return overview(request, context)
        return screen(request, **context)
    feature = MESSAGES if chat is not None else FEATURES.get(item)
    if feature is None:
        raise Http404
    if role not in feature.roles or not CurrentMembership().has_permission(request, None):
        return HttpResponseForbidden()

    if request.method == "POST":
        status = submit(request, feature, chat)
        if 200 <= status < 300:
            if chat is not None and not api_call(request, care.Messages, "GET", pk=chat).status_code == 200:
                return redirect("portal-section", item="emergency")
            return redirect(request.get_full_path())
        errors = {400: "تحقق من الحقول المطلوبة.", 403: "لا تملك صلاحية تنفيذ العملية.",
                  404: "تعذر العثور على الطلب.", 409: "تعذر تنفيذ العملية في الحالة الحالية.",
                  429: "طلبات كثيرة. حاول بعد دقيقة."}
        if item == "emergency" and status == 503:
            errors[503] = "خدمة محادثة الطوارئ غير متاحة حالياً."
        context["error"] = errors.get(status, "تعذر تنفيذ العملية.")
    else:
        status = 200
    kwargs = {"pk":chat} if chat is not None else dict(feature.kwargs)
    response = api_call(request, feature.view, "GET", **kwargs)
    if response.status_code >= 400:
        return screen(request, response.status_code, error="تعذر عرض البيانات.", **{
            key:value for key,value in context.items() if key != "error"})
    rows = []
    if feature.view is directory.Phones:
        data = [response.data]
    else:
        data = response.data["results"] if "results" in response.data else [response.data.get("data") or {}]
    for row in data:
        link = ""
        if item == "emergency" and (role == "patient" or str(request.user.pk) == str(row["doctor_id"])):
            link = reverse("portal-chat", args=[row["id"]])
        elif item == "records" and row.get("file_name"):
            link = f"/v2/medical/records/{row['id']}"
        elif chat and row.get("attachment_mime"):
            link = f"/v2/emergency/chats/{chat}/images/{row['id']}"
        elif item == "centers":
            link = reverse("portal-section", args=["doctors"]) + f"?center={row['account_id']}"
        elif item == "home-requests" and row.get("provider_kind") == "lab":
            link = reverse("portal-home-files", args=[row["id"]])
        elif item == "bookings" and role in ("doctor", "center_doctor") and row["status"] in (
                "pending", "confirmed", "completed"):
            link = reverse("portal-patient-chart", args=[row["patient_id"]])
        row_actions = [form for idx, action in enumerate(feature.row_actions, len(feature.actions))
                       if (form := action_for(action, idx, role, row))]
        portrait = row.get("image_url" if item == "centers" else "photo_url", "")
        prefix = "/center-portraits/" if item == "centers" else "/doctor-portraits/"
        photo = portrait if item in ("doctors", "centers") and isinstance(portrait, str) and portrait.startswith(prefix) else ""
        map_url = None
        if item == "doctors":
            row["specialty_name"] = row["specialty__name_ar"] or row["specialty_name"]
            candidate = row["practice__maps_url"]
            if candidate:
                try:
                    parsed = urlsplit(candidate)
                    if parsed.scheme == "https" and parsed.hostname and not parsed.username and not parsed.password:
                        map_url = candidate
                except ValueError:
                    pass
        rows.append({"photo": photo, "cells": [(label, row.get(key)) for key, label in feature.columns],
                     "forms": row_actions, "link": link, "map_url": map_url})
    pages = {}
    for direction in ("next", "previous"):
        if url := response.data.get(direction):
            cursor = parse_qs(urlsplit(url).query).get("cursor")
            if cursor:
                query = request.GET.copy()
                query["cursor"] = cursor[0]
                pages[direction] = "?" + query.urlencode()
    context["link_label"] = {"home-requests": "مرفقات الزيارة", "bookings": "السجل الطبي"}.get(
        item, "عرض التفاصيل")
    context.update(title=feature.label, columns=[label for _, label in feature.columns],
                   rows=rows, pages=pages, in_section=True,
                   forms=[form for idx, action in enumerate(feature.actions)
                          if (form := action_for(action, idx, role))])
    return screen(request, status, **context)
