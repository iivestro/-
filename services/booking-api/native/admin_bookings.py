"""Read-only administration listing with a bounded chronological query."""

from datetime import datetime
from uuid import UUID

from django.core import signing
from django.db.models import Case, CharField, F, Q, When
from django.db.models.functions import Coalesce
from django.http import HttpResponseForbidden
from django.utils.crypto import salted_hmac
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_GET
from rest_framework.response import Response
from rest_framework.views import APIView

from .admin_accounts_portal import admin_template
from .care import require
from .models import Appointment
from .portal_pages import api_call

STATUSES = {
    "pending": "بانتظار التأكيد",
    "confirmed": "مؤكد",
    "completed": "مكتمل",
    "cancelled": "ملغي",
    "rejected": "مرفوض",
}
PAGE_SIZE = 50
CURSOR_SALT = "hader-admin-bookings"


class AdminBookings(APIView):
    def get(self, request):
        require(request, "admin")
        query = request.query_params.get("q", "").strip()[:150]
        status = request.query_params.get("status", "")
        kind = request.query_params.get("kind", "")
        if status not in ("", *STATUSES) or kind not in ("", "doctor", "center"):
            return Response({"detail": "Invalid filter."}, status=400)
        filter_key = salted_hmac(
            CURSOR_SALT, "\0".join((query, status, kind)), algorithm="sha256"
        ).hexdigest()
        bookings = Appointment.objects.annotate(
            patient_name=F("patient__full_name"),
            patient_phone=Coalesce(
                "patient__contact__phone",
                Case(
                    When(
                        patient__username__regex=r"^(?:\+9647|07)[0-9]{9}$",
                        then=F("patient__username"),
                    ),
                    output_field=CharField(),
                ),
            ),
            doctor_name=F("clinic__doctor__full_name"),
            specialty=Coalesce("clinic__specialty__name_ar", "clinic__specialty_name"),
            center_name=Coalesce(
                "clinic__center__centerprofile__name", "clinic__center__full_name"
            ),
        )
        if query:
            phones = Q(patient_phone__icontains=query)
            if query.isascii() and query.isdigit() and query.startswith("07"):
                phones |= Q(patient_phone__icontains="+964" + query[1:])
            bookings = bookings.filter(
                phones
                | Q(patient_name__icontains=query)
                | Q(doctor_name__icontains=query)
                | Q(specialty__icontains=query)
                | Q(center_name__icontains=query),
            )
        if status:
            bookings = bookings.filter(status=status)
        if kind:
            bookings = bookings.filter(clinic__center__isnull=kind == "doctor")
        if cursor := request.query_params.get("cursor"):
            try:
                stamp, appointment_id, cursor_filter = signing.loads(
                    cursor,
                    salt=CURSOR_SALT,
                    max_age=3600,
                )
                if filter_key != cursor_filter:
                    raise ValueError
                boundary = datetime.fromisoformat(stamp) if stamp else None
                uid = UUID(appointment_id)
            except (signing.BadSignature, TypeError, ValueError):
                return Response({"detail": "Invalid cursor."}, status=400)
            if boundary is None:
                bookings = bookings.filter(created_at__isnull=True, pk__lt=uid)
            else:
                bookings = bookings.filter(
                    Q(created_at__lt=boundary)
                    | Q(created_at=boundary, pk__lt=uid)
                    | Q(created_at__isnull=True),
                )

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
        results = rows[:PAGE_SIZE]
        next_cursor = None
        if len(rows) > PAGE_SIZE:
            last = results[-1]
            next_cursor = signing.dumps(
                [
                    last["created_at"].isoformat() if last["created_at"] else None,
                    str(last["id"]),
                    filter_key,
                ],
                salt=CURSOR_SALT,
            )
        return Response({"results": results, "next": next_cursor})


@never_cache
@require_GET
def bookings_page(request):
    if not request.user.is_authenticated or request.user.role != "admin":
        return HttpResponseForbidden()
    response = api_call(request, AdminBookings, "GET")
    parameters = request.GET.copy()
    parameters.pop("cursor", None)
    first = parameters.urlencode()
    data = response.data if response.status_code == 200 else {"results": [], "next": None}
    current_page = request.GET.get("cursor")
    if cursor := data["next"]:
        parameters["cursor"] = cursor
    for row in data["results"]:
        row["status_label"] = STATUSES.get(row["status"], row["status"])
    return admin_template(
        request,
        "admin_bookings.html",
        status=response.status_code,
        rows=data["results"],
        error=response.status_code != 200,
        query=request.GET.get("q", "")[:150],
        current_status=request.GET.get("status", ""),
        current_kind=request.GET.get("kind", ""),
        statuses=STATUSES.items(),
        first=first if current_page else None,
        later=parameters.urlencode() if data["next"] else None,
    )
