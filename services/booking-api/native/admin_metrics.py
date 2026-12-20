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
        accounts = Account.objects.filter(role__in=("patient", "doctor", "center_doctor")).aggregate(
            patients=Count("pk", filter=Q(role="patient")),
            doctors=Count("pk", filter=Q(role__in=("doctor", "center_doctor"))),
        )
        bookings = Appointment.objects.aggregate(
            bookings=Count("pk"), booking_patients=Count("patient_id", distinct=True),
        )
        return Response({**accounts, **bookings})


class AdminTrends(APIView):
    def get(self, request):
        require(request, "admin")
        today = timezone.localdate(timezone=BAGHDAD)
        first = today - timedelta(days=29)
        start = datetime.combine(first, time.min, BAGHDAD)
        end = datetime.combine(today + timedelta(days=1), time.min, BAGHDAD)
        joined = Account.objects.filter(date_joined__gte=start, date_joined__lt=end,
                                        role__in=("patient", "doctor", "center_doctor"))
        account_counts = {
            row["day"]: row for row in joined.annotate(day=TruncDate("date_joined", tzinfo=BAGHDAD))
            .values("day").annotate(patients=Count("pk", filter=Q(role="patient")),
                                   doctors=Count("pk", filter=Q(role__in=("doctor", "center_doctor"))))
        }
        booking_counts = dict(
            Appointment.objects.filter(created_at__gte=start, created_at__lt=end)
            .annotate(day=TruncDate("created_at", tzinfo=BAGHDAD)).values("day")
            .annotate(total=Count("pk")).values_list("day", "total")
        )
        days = []
        for offset in range(30):
            day = first + timedelta(days=offset)
            accounts = account_counts.get(day, {})
            days.append({"date": day.isoformat(), "patients": accounts.get("patients", 0),
                         "doctors": accounts.get("doctors", 0), "bookings": booking_counts.get(day, 0)})
        return Response({"timezone": "Asia/Baghdad", "days": days})


def chart_series(days):
    """Translate verified daily counts into three deterministic graph paths."""
    if not days:
        return []
    charts = []
    for key, title in (("patients", "نمو تسجيل المراجعين"), ("bookings", "نمو الحجوزات"),
                       ("doctors", "نمو تسجيل الأطباء")):
        maximum = max(1, max(day[key] for day in days))
        markers = [
            {"x": f"{40 + index * 520 / max(1, len(days) - 1):.2f}",
             "y": f"{154 - day[key] * 124 / maximum:.2f}",
             "date": day["date"], "value": day[key]}
            for index, day in enumerate(days)
        ]
        points = " ".join(f"{mark['x']},{mark['y']}" for mark in markers)
        charts.append({"key": key, "title": title, "maximum": maximum, "points": points,
                       "markers": [mark for mark in markers if mark["value"]],
                       "first": days[0]["date"], "last": days[-1]["date"],
                       "peak": max(day[key] for day in days), "today": days[-1][key],
                       "total": sum(day[key] for day in days)})
    return charts


@never_cache
@require_GET
def dashboard(request):
    response = api_call(request, AdminMetrics, "GET")
    if response.status_code == 403:
        return admin_template(request, "admin_metrics.html", status=403, denied=True)
    if response.status_code != 200:
        return admin_template(request, "admin_metrics.html", status=response.status_code, unavailable=True)
    trend = api_call(request, AdminTrends, "GET")
    days = trend.data["days"] if trend.status_code == 200 else None
    return admin_template(request, "admin_metrics.html",
                          days=days, charts=chart_series(days),
                          metrics=[(label, response.data[key]) for key, label in LABELS])
