"""Aggregate indicators from the independent database for the administration portal."""

from datetime import datetime, time, timedelta

from django.db.models import Count, Q
from django.db.models.functions import TruncDate
from django.utils import timezone
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_GET
from rest_framework.response import Response
from rest_framework.views import APIView

from booking.contracts import BAGHDAD

from .admin_accounts_portal import admin_template
from .models import Account, Appointment
from .care import require
from .portal_pages import api_call


LABELS = (
    ("patients", "إجمالي المراجعين المسجلين"),
    ("booking_patients", "المراجعون الذين حجزوا"),
    ("doctors", "إجمالي الأطباء المسجلين"),
    ("bookings", "إجمالي الحجوزات"),
)


class AdminMetrics(APIView):
    def get(self, request):
        require(request, "admin")
        accounts = Account.objects.filter(
            role__in=("patient", "doctor", "center_doctor")
        ).aggregate(
            patients=Count("pk", filter=Q(role="patient")),
            doctors=Count("pk", filter=Q(role__in=("doctor", "center_doctor"))),
        )
        bookings = Appointment.objects.aggregate(
            bookings=Count("pk"),
            booking_patients=Count("patient_id", distinct=True),
        )
        return Response({**accounts, **bookings})


class AdminTrends(APIView):
    def get(self, request):
        require(request, "admin")
        today = timezone.localdate(timezone=BAGHDAD)
        first = today - timedelta(days=29)
        start = datetime.combine(first, time.min, BAGHDAD)
        end = datetime.combine(today + timedelta(days=1), time.min, BAGHDAD)
        joined = Account.objects.filter(
            date_joined__gte=start,
            date_joined__lt=end,
            role__in=("patient", "doctor", "center_doctor"),
        )
        account_counts = {
            row["day"]: row
            for row in joined.annotate(day=TruncDate("date_joined", tzinfo=BAGHDAD))
            .values("day")
            .annotate(
                patients=Count("pk", filter=Q(role="patient")),
                doctors=Count("pk", filter=Q(role__in=("doctor", "center_doctor"))),
            )
        }
        booking_counts = dict(
            Appointment.objects.filter(created_at__gte=start, created_at__lt=end)
            .annotate(day=TruncDate("created_at", tzinfo=BAGHDAD))
            .values("day")
            .annotate(total=Count("pk"))
            .values_list("day", "total")
        )
        days = []
        for offset in range(30):
            day = first + timedelta(days=offset)
            accounts = account_counts.get(day, {})
            days.append(
                {
                    "date": day.isoformat(),
                    "patients": accounts.get("patients", 0),
                    "doctors": accounts.get("doctors", 0),
                    "bookings": booking_counts.get(day, 0),
                }
            )
        return Response({"timezone": "Asia/Baghdad", "days": days})


@never_cache
@require_GET
def dashboard(request):
    response = api_call(request, AdminMetrics, "GET")
    if response.status_code == 403:
        return admin_template(request, "admin_metrics.html", status=403, denied=True)
    if response.status_code != 200:
        return admin_template(
            request, "admin_metrics.html", status=response.status_code, unavailable=True
        )
    trend = api_call(request, AdminTrends, "GET")
    return admin_template(
        request,
        "admin_metrics.html",
        days=trend.data["days"] if trend.status_code == 200 else None,
        metrics=[(label, response.data[key]) for key, label in LABELS],
    )
