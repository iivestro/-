from django.db import transaction
from django.db.models import Q
from rest_framework import serializers, status
from rest_framework.exceptions import NotFound, PermissionDenied
from rest_framework.pagination import CursorPagination
from rest_framework.response import Response
from rest_framework.views import APIView
from booking.contracts import BAGHDAD, BookingDecision, BookingRequest
from datetime import datetime
from .models import Appointment, Clinic
from .views import PatientOnly


class BookingData(serializers.ModelSerializer):
    class Meta:
        model = Appointment
        fields = ["id", "clinic_id", "patient_id", "requested_date", "appointment_at", "status",
                  "notes", "rejection_reason"]


class BookingPages(CursorPagination):
    ordering = "-id"
    page_size = 50


def parse(contract, data):
    try:
        return contract.parse(data)
    except (ValueError, TypeError, KeyError):
        raise serializers.ValidationError("Invalid booking details.")


class Bookings(APIView):
    def get(self, request):
        account = request.user
        if account.role == "patient":
            scope = Q(patient=account)
        elif account.role in ("doctor", "center_doctor"):
            scope = Q(clinic__doctor=account)
        elif account.role == "medical_center":
            scope = Q(clinic__center=account)
        else:
            raise PermissionDenied()
        pages = BookingPages()
        rows = pages.paginate_queryset(Appointment.objects.filter(scope), request)
        return pages.get_paginated_response(BookingData(rows, many=True).data)

    @transaction.atomic
    def post(self, request):
        if not PatientOnly().has_permission(request, self):
            raise PermissionDenied()
        item = parse(BookingRequest, request.data)
        clinic = Clinic.objects.select_for_update(of=("self",)).filter(pk=item.doctor_id,
            center_id=item.center_id, doctor__is_active=True,
            doctor__role="doctor" if item.kind == "doctor" else "center_doctor")
        if item.kind == "center":
            clinic = clinic.filter(center__is_active=True, center__role="medical_center")
        clinic = clinic.first()
        if not clinic:
            raise NotFound()
        active = Appointment.objects.filter(clinic=clinic, requested_date=item.day,
                                            status__in=["pending", "confirmed"])
        if active.filter(patient=request.user).exists() or active.count() >= clinic.daily_limit:
            return Response({"detail": "Booking unavailable."}, status.HTTP_409_CONFLICT)
        row = Appointment.objects.create(patient=request.user, clinic=clinic, requested_date=item.day,
                                         notes=item.notes)
        return Response(BookingData(row).data, status.HTTP_201_CREATED)


class Decide(APIView):
    @transaction.atomic
    def post(self, request):
        item = parse(BookingDecision, request.data)
        account = request.user
        if item.action == "cancel" and account.role == "patient":
            scope = Q(patient=account)
        elif item.action != "cancel" and account.role in ("doctor", "center_doctor"):
            scope = Q(clinic__doctor=account)
        elif item.action != "cancel" and account.role == "medical_center":
            scope = Q(clinic__center=account)
        else:
            raise PermissionDenied()
        row = Appointment.objects.select_for_update(of=("self",)).filter(scope, pk=item.appointment_id,
            clinic__center__isnull=item.kind == "doctor").first()
        if not row:
            raise NotFound()
        transitions = {"confirm": ({"pending"}, "confirmed"), "reject": ({"pending"}, "rejected"),
                       "reschedule": ({"confirmed"}, "confirmed"), "complete": ({"confirmed"}, "completed"),
                       "cancel": ({"pending", "confirmed"}, "cancelled")}
        allowed, target = transitions[item.action]
        if row.status not in allowed:
            return Response({"detail": "Invalid transition."}, status.HTTP_409_CONFLICT)
        if item.appointment_at:
            stamp = datetime.fromisoformat(item.appointment_at)
            if stamp.astimezone(BAGHDAD).date() != row.requested_date:
                return Response({"detail": "Time outside booked day."}, status.HTTP_409_CONFLICT)
            row.appointment_at = stamp
        row.status = target
        row.rejection_reason = item.rejection_reason
        row.save(update_fields=["status", "appointment_at", "rejection_reason"])
        return Response(BookingData(row).data)
