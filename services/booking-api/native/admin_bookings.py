"""Read-only administration listing with a bounded chronological query."""

from datetime import date, datetime
from uuid import UUID

from django.core import signing
from django.db.models import Case, CharField, F, Q, Value, When
from django.db.models.functions import Coalesce, NullIf
from django.http import HttpResponseForbidden
from django.shortcuts import redirect
from django.utils.crypto import salted_hmac
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_http_methods
from rest_framework.response import Response
from rest_framework.views import APIView

from .admin_accounts_portal import admin_template
from .care import require, HomeDecision
from .appointments import Decide
from .models import Appointment, HomeRequest
from .portal_pages import api_call

STATUSES = {
    "en_route": "في الطريق",
    "arrived": "وصل",
    "accepted": "مقبول",
    "quoted": "تم تحديد الأجرة",
    "results_ready": "النتائج جاهزة",
    "pending": "بانتظار التأكيد",
    "confirmed": "مؤكد",
    "completed": "مكتمل",
    "cancelled": "ملغي",
    "rejected": "مرفوض",
}
PAGE_SIZE = 50
CURSOR_SALT = "hader-admin-bookings"


def account_phone():
    return Coalesce(
        NullIf("patient__contact__phone", Value("")),
        Case(
            When(patient__username__regex=r"^(?:\+9647|07)[0-9]{9}$", then=F("patient__username")),
            output_field=CharField(),
        ),
    )


def phone_search(query):
    phones = Q(patient_phone__icontains=query)
    if query.isascii() and query.isdigit() and query.startswith("07"):
        phones |= Q(patient_phone__icontains="+964" + query[1:])
    return phones


class AdminBookings(APIView):
    def get(self, request):
        require(request, "admin")
        query = request.query_params.get("q", "").strip()[:150]
        status = request.query_params.get("status", "")
        kind = request.query_params.get("kind", "")
        if status not in ("", *STATUSES) or kind not in (
            "",
            "doctor",
            "center",
            "lab",
            "nurse",
        ):
            return Response({"detail": "Invalid filter."}, status=400)
        day = request.query_params.get("date", "")
        homes = HomeRequest.objects.select_related("patient", "provider__account").only(
            "id",
            "patient__full_name",
            "provider__kind",
            "provider__account__full_name",
            "contact_phone",
            "arrival",
            "status",
            "created_at",
        ).annotate(patient_phone=Coalesce(account_phone(), NullIf("contact_phone", Value(""))))
        if day:
            try:
                day = date.fromisoformat(day).isoformat()
            except ValueError:
                return Response(status=400)
            homes = homes.filter(arrival__date=day)
        if query:
            homes = homes.filter(
                Q(patient__full_name__icontains=query)
                | Q(provider__account__full_name__icontains=query)
                | phone_search(query)
                | Q(contact_phone__icontains=query)
            )
        if status:
            homes = homes.filter(status=status)
        if kind == "lab":
            homes = homes.filter(provider__kind="lab")
        elif kind == "nurse":
            homes = homes.exclude(provider__kind="lab")
        elif kind:
            homes = homes.none()
        filter_key = salted_hmac(
            CURSOR_SALT, "\0".join((query, status, kind, day)), algorithm="sha256"
        ).hexdigest()
        bookings = Appointment.objects.annotate(
            patient_name=F("patient__full_name"),
            patient_phone=account_phone(),
            doctor_name=F("clinic__doctor__full_name"),
            specialty=Coalesce("clinic__specialty__name_ar", "clinic__specialty_name"),
            center_name=Coalesce(
                "clinic__center__centerprofile__name", "clinic__center__full_name"
            ),
        )
        if query:
            bookings = bookings.filter(
                phone_search(query)
                | Q(patient_name__icontains=query)
                | Q(doctor_name__icontains=query)
                | Q(specialty__icontains=query)
                | Q(center_name__icontains=query),
            )
        if status:
            bookings = bookings.filter(status=status)
        if day:
            bookings = bookings.filter(
                Q(appointment_at__date=day) | Q(appointment_at=None, requested_date=day)
            )
        if kind in ("lab", "nurse"):
            bookings = bookings.none()
        elif kind:
            bookings = bookings.filter(clinic__center__isnull=kind == "doctor")
        if cursor := request.query_params.get("cursor"):
            try:
                stamp, source, appointment_id, cursor_filter = signing.loads(
                    cursor,
                    salt=CURSOR_SALT,
                    max_age=3600,
                )
                if filter_key != cursor_filter:
                    raise ValueError
                boundary = datetime.fromisoformat(stamp) if stamp else None

                def remaining(rows, table):
                    same = rows.filter(created_at=boundary)
                    if table == source:
                        same = same.filter(
                            pk__lt=UUID(appointment_id)
                            if table
                            else int(appointment_id)
                        )
                    elif table > source:
                        same = rows.none()
                    if boundary is None:
                        return same
                    return same | rows.filter(
                        Q(created_at__lt=boundary) | Q(created_at__isnull=True)
                    )

                bookings = remaining(bookings, 1)
                homes = remaining(homes, 0)
            except (signing.BadSignature, TypeError, ValueError):
                return Response({"detail": "Invalid cursor."}, status=400)

        rows = list(
            bookings.order_by(F("created_at").desc(nulls_last=True), "-pk").values(
                "id",
                "patient_name",
                "patient_phone",
                "doctor_name",
                "specialty",
                "center_name",
                "requested_date",
                "appointment_at",
                "status",
                "created_at",
            )[: PAGE_SIZE + 1]
        )
        for row in rows:
            row["kind"] = "مركز طبي" if row["center_name"] is not None else "طبيب"
        for item in homes.order_by(F("created_at").desc(nulls_last=True), "-pk")[
            : PAGE_SIZE + 1
        ]:
            rows.append(
                dict(
                    id=item.pk,
                    patient_name=item.patient.full_name,
                    patient_phone=item.patient_phone,
                    kind="مختبر منزلي"
                    if item.provider.kind == "lab"
                    else "تمريض منزلي",
                    provider_name=item.provider.account.full_name,
                    created_at=item.created_at,
                    appointment_at=item.arrival,
                    status=item.status,
                )
            )
        rows.sort(
            key=lambda r: (
                r["created_at"] is not None,
                r["created_at"],
                int("provider_name" not in r),
                r["id"],
            ),
            reverse=True,
        )
        results = rows[:PAGE_SIZE]
        next_cursor = None
        if len(rows) > PAGE_SIZE:
            last = results[-1]
            next_cursor = signing.dumps(
                [
                    last["created_at"].isoformat() if last["created_at"] else None,
                    int("provider_name" not in last),
                    str(last["id"]),
                    filter_key,
                ],
                salt=CURSOR_SALT,
            )
        return Response({"results": results, "next": next_cursor})


@never_cache
@csrf_protect
@require_http_methods(["GET", "POST"])
def bookings_page(request):
    if not request.user.is_authenticated or not request.user.is_active or request.user.role != "admin":
        return HttpResponseForbidden()
    cancel_error = False
    if request.method == "POST":
        kind = request.POST.get("kind")
        booking_id = request.POST.get("booking_id", "")
        if request.POST.get("action") != "cancel" or request.POST.get("confirm") != "on":
            cancel_error = True
        elif kind in ("doctor", "center"):
            result = api_call(request, Decide, "POST", dict(kind=kind, appointment_id=booking_id, action="cancel", cancellation_reason="إلغاء من الإدارة"))
            cancel_error = result.status_code != 200
        elif kind == "home" and booking_id.isascii() and booking_id.isdigit() and len(booking_id) <= 18:
            result = api_call(request, HomeDecision, "POST", {"status": "cancelled", "cancellation_reason": "إلغاء من الإدارة"}, pk=int(booking_id))
            cancel_error = result.status_code != 204
        else:
            cancel_error = True
        if not cancel_error:
            request.admin_activity = "إلغاء حجز"
            return redirect("portal-admin-bookings")
    response = api_call(request, AdminBookings, "GET")
    parameters = request.GET.copy()
    parameters.pop("cursor", None)
    first = parameters.urlencode()
    data = (
        response.data if response.status_code == 200 else {"results": [], "next": None}
    )
    current_page = request.GET.get("cursor")
    if cursor := data["next"]:
        parameters["cursor"] = cursor
    for row in data["results"]:
        row["status_label"] = STATUSES.get(row["status"], row["status"])
        if "provider_name" in row:
            row["service_name"] = row["provider_name"]
            row["cancel_kind"] = "home"
            row["can_cancel"] = row["status"] in ("pending", "quoted", "confirmed", "accepted")
        else:
            row["service_name"] = row["center_name"] or row["doctor_name"]
            row["cancel_kind"] = "center" if row["center_name"] is not None else "doctor"
            row["can_cancel"] = row["status"] in ("pending", "confirmed")
    return admin_template(
        request,
        "admin_bookings.html",
        status=400 if cancel_error else response.status_code,
        cancel_error=cancel_error,
        rows=data["results"],
        error=response.status_code != 200,
        query=request.GET.get("q", "")[:150],
        current_status=request.GET.get("status", ""),
        current_kind=request.GET.get("kind", ""),
        day=request.GET.get("date", ""),
        statuses=STATUSES.items(),
        first=first if current_page else None,
        later=parameters.urlencode() if data["next"] else None,
    )
