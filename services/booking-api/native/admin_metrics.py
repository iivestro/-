"""Aggregate indicators from the independent database for the administration portal."""
from django.db.models import Count, Q
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_GET
from rest_framework.response import Response
from rest_framework.views import APIView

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


@never_cache
@require_GET
def dashboard(request):
    response = api_call(request, AdminMetrics, "GET")
    if response.status_code == 403:
        return admin_template(request, "admin_metrics.html", status=403, denied=True)
    if response.status_code != 200:
        return admin_template(request, "admin_metrics.html", status=response.status_code, unavailable=True)
    return admin_template(request, "admin_metrics.html",
                          metrics=[(label, response.data[key]) for key, label in LABELS])
