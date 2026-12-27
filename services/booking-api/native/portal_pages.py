import json
from dataclasses import replace
from datetime import datetime
from urllib.parse import parse_qs, urlsplit
from uuid import UUID

from django.conf import settings
from django.contrib.auth import authenticate, logout
from django.db.models import F
from django.utils import timezone
from django.http import Http404, HttpResponseForbidden
from django.shortcuts import redirect, render
from django.test.client import RequestFactory
from django.urls import reverse
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_protect, ensure_csrf_cookie
from django.views.decorators.http import require_http_methods

from booking.contracts import BAGHDAD
from . import appointments, care, directory, operations, views
from .admin_mfa import complete_login
from .admin_permissions import navigation, scopes_for
from .subscription_display import subscription_display
from .permissions import CurrentMembership
from .provider_credentials import reviewed_accounts
from .portal_features import CLINICIANS, FEATURES, ROLE_LABELS
from .portrait_portal import AdminLoginThrottle
from .views import identifier


ALIASES = {
    "patients.html": "patient", "doctor.html": "doctor", "medical-center.html": "medical_center",
    "admin.html": "admin",
}


def screen(request, status=200, *, template="portal.html", **context):
    context["admin_shell"] = (settings.HADER_MOBILE_ADMIN_ONLY and template != "admin_dashboard.html"
                              and context.get("admin", False))
    if context["admin_shell"]:
        context["admin_nav"] = navigation(scopes_for(request.user), request)
    response = render(request, template, context, status=status)
    response["Content-Security-Policy"] = (
        "default-src 'none'; script-src 'none'; img-src 'self'; style-src 'self'; "
        "form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
    )
    response["Referrer-Policy"] = "same-origin"
    response["X-Frame-Options"] = "DENY"
    return response


def api_call(request, view, method, data=None, *, forward_files=True, **kwargs):
    # Use the existing API authentication, permissions, throttles and validators for HTML too.
    meta = {key: request.META[key] for key in ("REMOTE_ADDR", "HTTP_X_FORWARDED_FOR",
            "HTTP_ORIGIN", "HTTP_REFERER", "HTTP_X_FORWARDED_PROTO") if key in request.META}
    meta["HTTP_HOST"] = request.get_host()
    if forward_files and method == "POST" and request.FILES:
        return view.as_view()(request, **kwargs)
    if request.method == "POST":
        meta["HTTP_X_CSRFTOKEN"] = request.POST.get("csrfmiddlewaretoken", "")
    factory = RequestFactory()
    if method == "GET":
        data = {key: request.GET[key] for key in ("cursor", "q", "center", "kind", "status", "date") if key in request.GET}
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
            if role in feature.roles]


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
        if action.view is directory.RepresentativeRenewal:
            expires = row.get("subscription_expires_at")
            hidden["expected_ends"] = expires.isoformat() if hasattr(expires, "isoformat") else expires or ""
        elif action.view is appointments.Bookings:
            hidden.update(doctor_id=row["doctor_id"], center_id=row.get("center_id") or "")
        elif action.view is appointments.Decide:
            hidden.update(appointment_id=row["id"], kind=row["kind"])
        elif action.view is care.Visits and action.method == "POST":
            hidden["slot"] = row["id"]
        elif action.view is care.Home and action.method == "POST":
            hidden["provider"] = row["account_id"]
    fields = action.fields
    if row is not None and action.view is care.Home and action.method == "POST":
        services = row.get("services") or []
        if not services:
            return None
        fields = tuple(
            replace(field, choices=tuple((name, name) for name in services))
            if field.kind == "checkbox-list" else field
            for field in fields
        )
    initial_services = ""
    if row is not None and any(field.kind == "line-list" for field in fields):
        initial_services = "\n".join(row.get("services") or [])
    return {"index": idx, "label": action.label, "fields": fields, "hidden": hidden,
            "initial_services": initial_services,
            "has_file": any(field.kind == "file" for field in fields)}


def submit(request, feature):
    try:
        index = int(request.POST["operation"])
        actions = feature.actions + feature.row_actions
        if not 0 <= index < len(actions):
            raise ValueError
        action = actions[index]
        if request.user.role not in action.roles:
            return 403
        params = {}
        if action.pk_field:
            uuid = action.pk_field == "account_id" or (action.view is operations.Queue and action.method == "POST")
            params["pk"] = record_id(request.POST["record"], uuid=uuid)
        payload = dict(action.values)
        for field in action.fields:
            if field.kind == "checkbox-list":
                payload[field.name] = request.POST.getlist(field.name)
                continue
            if field.kind == "line-list":
                if field.name not in request.POST or request.POST.get("confirm_services") != "yes":
                    return 400
                payload[field.name] = [
                    line.strip()
                    for line in request.POST.get(field.name, "").splitlines()
                    if line.strip()
                ]
                continue
            value = request.POST.get(field.name, "")
            if value or feature.view is views.PatientHistory:
                if field.kind == "datetime-local":
                    value = datetime.fromisoformat(value).replace(tzinfo=BAGHDAD).isoformat()
                payload[field.name] = value
        if action.view is directory.RepresentativeRenewal:
            payload["expected_ends"] = request.POST.get("expected_ends") or None
        elif action.view is appointments.Bookings:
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


def row_map_url(item, row):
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
    return map_url


def section_row_link(item, role, row):
    if item == "records" and row.get("file_name"):
        return f"/v2/medical/records/{row['id']}"
    if item == "centers":
        return reverse("portal-section", args=["doctors"]) + f"?center={row['account_id']}"
    if item == "home-requests" and row.get("provider_kind") == "lab":
        return reverse("portal-home-files", args=[row["id"]])
    if (
        item == "bookings"
        and role in ("doctor", "center_doctor")
        and row["status"] in ("pending", "confirmed", "completed")
    ):
        return reverse("portal-patient-chart", args=[row["patient_id"]])
    return ""


def section_row_portrait(item, row):
    if item not in ("doctors", "centers"):
        return ""
    portrait = row.get("image_url" if item == "centers" else "photo_url", "")
    prefix = "/center-portraits/" if item == "centers" else "/doctor-portraits/"
    return portrait if isinstance(portrait, str) and portrait.startswith(prefix) else ""


def section_data(feature, response):
    if feature.view is directory.Phones:
        return [response.data]
    if "results" in response.data:
        return response.data["results"]
    return [response.data.get("data") or {}]


def visible_forms(actions, role, row=None, index_offset=0):
    return [
        form
        for index, action in enumerate(actions, index_offset)
        if (form := action_for(action, index, role, row))
    ]


def credential_cards(item, role, rows):
    """Fetch the latest review for the visible administrative page in one query."""
    if role != "admin" or item not in ("rep-admin", "home-admin"):
        return {}
    provider_role = "representative" if item == "rep-admin" else "home_service_provider"
    accounts = reviewed_accounts().filter(
        pk__in=[row["account_id"] for row in rows], role=provider_role, archived_at__isnull=True,
    ).annotate(review_expiry=F("credential_expires"), review_verified=F("credential_verified"))
    today = timezone.localdate()
    cards = {}
    for account in accounts:
        expiry = account.review_expiry
        if expiry is None:
            label = "لم يُسجّل اعتماد مكتبي"
        elif not account.review_verified:
            label = "الاعتماد غير موثّق"
        elif expiry < today:
            label = "الاعتماد منتهي الصلاحية"
        else:
            label = "الاعتماد ساري الصلاحية"
        cards[str(account.pk)] = {
            "account_id": account.pk, "label": label, "expires": expiry,
            "password_ready": account.has_usable_password(),
        }
    return cards


def render_section_row(feature, item, role, row, credentials=None):
    link = section_row_link(item, role, row)
    forms = visible_forms(feature.row_actions, role, row, len(feature.actions))
    photo = section_row_portrait(item, row)
    map_url = row_map_url(item, row)
    cells = [
        (label, "، ".join(row.get(key) or [])
         if key in ("services", "selected_services") else row.get(key))
        for key, label in feature.columns
    ]
    if item == "home-admin":
        cells = [(label, ("فعّال" if value else "موقوف") if label == "الحالة" else value) for label, value in cells]
    if item == "rep-admin":
        statuses = {"pending": "قيد المراجعة", "pending_email": "بانتظار التحقق", "approved": "معتمد",
                    "rejected": "مرفوض", "suspended": "معلّق"}
        cells = [(label, statuses.get(value, value) if label == "الحالة" else value) for label, value in cells]
    subscription = subscription_display(row.get("subscription_started_at"), row.get("subscription_expires_at")) if item in ("home-admin", "rep-admin") else None
    if item in ("home-admin", "rep-admin"):
        cells = [(label, value) for label, value in cells if label not in ("انتهاء الاشتراك", "تاريخ الاشتراك", "بداية الاشتراك")]
    return {
        "provider_admin": item == "home-admin",
        "credential": (credentials or {}).get(str(row.get("account_id"))),
        "subscription_section": item in ("home-admin", "rep-admin"),
        "archive_id": row.get("account_id") if item == "home-admin" else None,
        "subscription": subscription,
        "photo": photo,
        "pending": item == "rep-admin" and row.get("status") in ("pending", "pending_email"),
        "cells": cells,
        "forms": forms,
        "link": link,
        "map_url": map_url,
    }


def pagination_links(request, response):
    pages = {}
    for direction in ("next", "previous"):
        if url := response.data.get(direction):
            cursor = parse_qs(urlsplit(url).query).get("cursor")
            if cursor:
                query = request.GET.copy()
                query["cursor"] = cursor[0]
                pages[direction] = "?" + query.urlencode()
    return pages


def render_portal_section(request, feature, item, role, context):
    status = 200
    if item in ("rep-admin", "home-admin"):
        feedback = request.session.get("office_approval_feedback", {})
        if feedback.get("section") == item:
            request.session.pop("office_approval_feedback", None)
            context.update({feedback["level"]: feedback["message"]})
    if request.method == "POST":
        status = submit(request, feature)
        if 200 <= status < 300:
            query = {"kind": request.GET["kind"]} if item == "home-admin" and request.GET.get("kind") else None
            return redirect(reverse("portal-section", args=[item], query=query))
        errors = {
            400: "تحقق من الحقول المطلوبة.",
            403: "لا تملك صلاحية تنفيذ العملية.",
            404: "تعذر العثور على الطلب.",
            409: "تعذر تنفيذ العملية في الحالة الحالية.",
            429: "طلبات كثيرة. حاول بعد دقيقة.",
        }
        context["error"] = errors.get(status, "تعذر تنفيذ العملية.")
        if item == "home-admin" and status == 409:
            context["error"] = "تعذر الاعتماد أو التعديل. راجع حالة الحساب والاعتماد المكتبي الظاهر أدناه."
        if item == "rep-admin" and status == 409 and request.POST.get("status") == "approved":
            context["error"] = "تعذر قبول المندوب. راجع الاعتماد المكتبي وصلاحيته واكتمال تفعيل الحساب."
    response = api_call(request, feature.view, "GET", **dict(feature.kwargs))
    if response.status_code >= 400:
        return screen(
            request, response.status_code, error="تعذر عرض البيانات.",
            **{key: value for key, value in context.items() if key != "error"},
        )
    raw_rows = section_data(feature, response)
    credentials = credential_cards(item, role, raw_rows)
    rows = [
        render_section_row(feature, item, role, row, credentials)
        for row in raw_rows
    ]
    pages = pagination_links(request, response)
    if item == "rep-admin":
        context.update(rep_pending=[row for row in rows if row["pending"]],
                       rep_other=[row for row in rows if not row["pending"]])
    context["link_label"] = {
        "home-requests": "مرفقات الزيارة",
        "bookings": "السجل الطبي",
    }.get(item, "عرض التفاصيل")
    context.update(
        title=feature.label, columns=[label for _, label in feature.columns],
        rows=rows, pages=pages, in_section=True,
        forms=visible_forms(feature.actions, role),
    )
    return screen(request, status, **context)


@never_cache
@csrf_protect
@require_http_methods(["GET", "POST"])
def portal(request, item=None, alias=None):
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
    if item is None:
        if role == "admin":
            from .admin_dashboard import overview
            return overview(request, context)
        return screen(request, **context)
    feature = FEATURES.get(item)
    if feature is None:
        raise Http404
    if role not in feature.roles or not CurrentMembership().has_permission(request, None):
        return HttpResponseForbidden()

    if item == "rep-admin":
        context["representative_search"] = True
        context["query"] = request.GET.get("q", "")[:150]
    if item == "home-admin":
        if error := request.session.pop("portal_access_error", ""):
            context["error"] = error
        if notice := request.session.pop("provider_archive_notice", ""):
            context["notice"] = notice
        category = request.GET.get("kind", "")
        if category:
            if category not in ("laboratory", "nursing"):
                raise Http404
            kinds = ("laboratory",) if category == "laboratory" else ("male", "female")
            # Keep the category during creation; API authorization still controls all actions.
            action = feature.actions[0]
            fields = tuple(replace(field, choices=tuple(choice for choice in field.choices if choice[0] in kinds))
                           if field.name == "kind" else field for field in action.fields)
            feature = replace(feature, label="إدارة المختبرات الطبية" if category == "laboratory" else "إدارة التمريض",
                              actions=(replace(action, fields=fields),))
            if request.method == "POST" and request.POST.get("operation") == "0" and request.POST.get("kind") not in kinds:
                return HttpResponseForbidden()
    return render_portal_section(request, feature, item, role, context)
