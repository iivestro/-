"""Read-only, account-scoped professional profiles and center monitoring."""
from datetime import datetime

from django.db.models import Count, Prefetch, Q
from rest_framework.pagination import CursorPagination
from rest_framework.response import Response
from rest_framework.views import APIView

from booking.contracts import BAGHDAD
from .appointments import ShiftData, owned_clinics
from .care import require
from .models import Appointment, CenterProfile, Clinic, Shift


def clinic_profile(clinic):
    practice = clinic.practice
    center = CenterProfile.objects.filter(account_id=clinic.center_id).first() if clinic.center_id else None
    return {
        "name": clinic.doctor.full_name,
        "specialty": clinic.specialty.name_ar if clinic.specialty else clinic.specialty_name,
        "qualification": clinic.qualification,
        "bio": clinic.bio,
        "experience_years": clinic.experience_years,
        "consultation_fee": str(clinic.consultation_fee) if clinic.consultation_fee is not None else None,
        "practice": center.name if center else practice.name if practice else "",
        "address": center.address if center else practice.address if practice else "",
        "city": center.city if center else practice.city if practice else "",
    }


def center_profile(account):
    center = CenterProfile.objects.filter(account=account).first()
    return {
        "name": center.name if center else account.full_name,
        "address": center.address if center else "",
        "city": center.city if center else "",
    }


class ProfessionalProfile(APIView):
    def get(self, request):
        require(request, "doctor", "center_doctor", "medical_center")
        account = request.user
        if account.role == "medical_center":
            data = center_profile(account)
        else:
            clinic = Clinic.objects.filter(doctor=account).select_related("doctor", "practice", "specialty").first()
            data = clinic_profile(clinic) if clinic else {"name": account.full_name}
        data.update(email=account.email, governorate=account.governorate)
        return Response(data, headers={"Cache-Control": "private, no-store"})


class CenterPages(CursorPagination):
    ordering = "doctor_id"
    page_size = 50


class CenterOverview(APIView):
    def get(self, request):
        require(request, "medical_center")
        today = datetime.now(BAGHDAD).date()
        clinics = owned_clinics(request.user)
        bookings = Appointment.objects.filter(clinic__in=clinics)
        totals = bookings.aggregate(
            bookings=Count("pk"),
            today_bookings=Count("pk", filter=Q(requested_date=today)),
            pending=Count("pk", filter=Q(status="pending")),
            confirmed=Count("pk", filter=Q(status="confirmed")),
        )
        totals["doctors"] = clinics.count()
        rows = clinics.select_related("doctor", "specialty").annotate(
            bookings=Count("appointment"),
            today_bookings=Count("appointment", filter=Q(appointment__requested_date=today)),
            pending=Count("appointment", filter=Q(appointment__status="pending")),
            confirmed=Count("appointment", filter=Q(appointment__status="confirmed")),
        ).prefetch_related(Prefetch("shift_set", queryset=Shift.objects.order_by("weekday", "starts")))
        pages = CenterPages()
        data = [
            {"id": str(clinic.pk), "name": clinic.doctor.full_name,
             "specialty": clinic.specialty.name_ar if clinic.specialty else clinic.specialty_name,
             "bookings": clinic.bookings, "today_bookings": clinic.today_bookings,
             "pending": clinic.pending, "confirmed": clinic.confirmed,
             "daily_limit": clinic.daily_limit,
             "shifts": ShiftData(clinic.shift_set.all(), many=True).data}
            for clinic in pages.paginate_queryset(rows, request)
        ]
        response = pages.get_paginated_response(data)
        response.data.update(profile=center_profile(request.user), totals=totals)
        response["Cache-Control"] = "private, no-store"
        return response
