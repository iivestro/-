from urllib.parse import parse_qs, urlencode, urlsplit

from django.http import HttpResponseForbidden
from django.shortcuts import redirect, render
from django.urls import reverse
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_http_methods, require_safe
from rest_framework.exceptions import APIException

from .home_files import HomeFiles
from .permissions import CurrentMembership
from .portal_pages import api_call
from .views import ClinicalRecords


def files_page(request, title, back, *, status=200, **context):
    response = render(
        request,
        "clinical_files.html",
        {
            "title": title,
            "back": back,
            **context,
        },
        status=status,
    )
    response["Content-Security-Policy"] = (
        "default-src 'none'; script-src 'none'; img-src 'self'; style-src 'self'; "
        "form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
    )
    response["X-Frame-Options"] = "DENY"
    response["Referrer-Policy"] = "same-origin"
    return response


def page_link(url):
    if not url:
        return ""
    cursor = parse_qs(urlsplit(url).query).get("cursor")
    if not cursor:
        return ""
    return "?" + urlencode({"cursor": cursor[0]})


@never_cache
@require_safe
def patient_chart(request, patient_id):
    if not CurrentMembership().has_permission(request, None):
        return HttpResponseForbidden()
    response = api_call(request, ClinicalRecords, "GET", patient_id=patient_id)
    back = reverse("portal-section", args=["bookings"])
    if response.status_code != 200:
        return files_page(
            request,
            "السجل الطبي",
            back,
            status=response.status_code,
            error="السجل غير متاح لهذا الحساب.",
        )
    data = response.data
    files = [
        {
            "name": row["title"],
            "date": row["record_date"],
            "url": f"/v2/clinical/patients/{patient_id}/records/{row['id']}",
        }
        for row in data["results"]
    ]
    return files_page(
        request,
        "السجل الطبي",
        back,
        files=files,
        history=data["history"],
        next_page=page_link(data["next"]),
        previous_page=page_link(data["previous"]),
    )


@never_cache
@csrf_protect
@require_http_methods(["GET", "POST"])
def visit_files(request, pk):
    if not CurrentMembership().has_permission(request, None):
        return HttpResponseForbidden()
    back = reverse("portal-section", args=["home-requests"])
    try:
        visit = HomeFiles().visit(request, pk)
    except APIException as exc:
        return files_page(
            request,
            "مرفقات الزيارة",
            back,
            status=exc.status_code,
            error="المرفقات غير متاحة لهذا الحساب.",
        )
    can_upload = HomeFiles.can_upload(visit, request.user.role)
    error = ""
    status = 200
    if request.method == "POST":
        if not request.FILES.get("file"):
            status = 400
        else:
            status = api_call(request, HomeFiles, "POST", pk=pk).status_code
        if status == 201:
            return redirect("portal-home-files", pk=pk)
        error = {
            400: "اختر ملف PDF أو صورة صالحة.",
            409: "رفع الملف غير متاح في حالة الزيارة الحالية.",
            503: "فحص الملف غير متاح مؤقتاً.",
        }.get(status, "تعذر رفع الملف.")
    response = api_call(request, HomeFiles, "GET", pk=pk)
    if response.status_code != 200:
        return files_page(
            request,
            "مرفقات الزيارة",
            back,
            status=response.status_code,
            error="تعذر تحميل المرفقات.",
        )
    files = [
        {
            "name": row["name"],
            "kind": "الوصفة" if row["kind"] == "prescription" else "نتيجة المختبر",
            "url": f"/v2/home/requests/{pk}/files/{row['id']}",
        }
        for row in response.data
    ]
    label = "رفع الوصفة" if request.user.role == "patient" else "رفع نتيجة المختبر"
    return files_page(
        request,
        "مرفقات الزيارة",
        back,
        status=status,
        files=files,
        error=error,
        upload=label if can_upload else "",
    )
