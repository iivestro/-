from django.db import transaction
from django.db.models import Case, Count, F, IntegerField, Min, OuterRef, Q, Subquery, Value, When
from django.db.models.functions import Coalesce, TruncDate
from rest_framework import serializers, status
from rest_framework.exceptions import NotFound, PermissionDenied
from rest_framework.pagination import CursorPagination
from rest_framework.response import Response
from rest_framework.views import APIView
from booking.contracts import BAGHDAD, BookingDecision, BookingRequest
from datetime import datetime, timedelta
from .push import enqueue, enqueue_many
from .idempotency import replayable_creation
from .models import Appointment, Clinic, Notice, QueueEntry
from .views import PatientOnly
from .directory import available
from .care import require
from .care_common import lock_active_patient


class BookingData(serializers.ModelSerializer):
    patient_name = serializers.CharField(source="patient.full_name", read_only=True)
    provider_name = serializers.CharField(source="clinic.doctor.full_name", read_only=True)
    kind = serializers.SerializerMethodField()
    patients_ahead = serializers.IntegerField(read_only=True)
    patient_age = serializers.IntegerField(read_only=True)
    patient_governorate = serializers.CharField(read_only=True)
    provider_specialty = serializers.CharField(read_only=True)
    center_name = serializers.CharField(read_only=True)
    queue_status = serializers.CharField(read_only=True)

    def get_kind(self, obj):
        return "center" if obj.clinic.center_id else "doctor"
    class Meta:
        model = Appointment
        fields = ["id", "clinic_id", "patient_id", "requested_date", "appointment_at", "status",
                  "notes", "rejection_reason", "cancellation_reason", "patient_name", "provider_name", "kind", "patients_ahead",
                  "patient_age", "patient_governorate", "provider_specialty", "center_name", "queue_status"]


def booking_payload_rows(rows):
    # Avoid materializing full Account and Clinic records (including auth fields
    # and profile/media text) for every read or cancellation. All fields read by
    # BookingData are still selected, so serialization makes no extra queries.
    return rows.select_related("patient", "clinic__doctor").only(
        "id", "patient_id", "clinic_id", "requested_date", "appointment_at",
        "status", "notes", "rejection_reason", "cancellation_reason",
        "patient__full_name", "clinic__doctor_id", "clinic__center_id",
        "clinic__doctor__full_name",
    )


def locked_clinic_schedule(clinic_id, day, patient_id=None):
    # Read availability, schedule and (for creation) occupancy after the clinic
    # lock is acquired. Independent aggregates avoid multiplying shift and
    # booking rows, and combine the checks in one database round trip.
    open_shift = Q(shift__is_available=True, shift__weekday=day.isoweekday() % 7)
    rows = Clinic.objects.filter(pk=clinic_id).filter(available("doctor__")).values("pk").annotate(
        shifts=Count("shift", filter=open_shift),
        capacity=Min("shift__daily_limit", filter=open_shift),
    )
    fields = ["shifts", "capacity"]
    if patient_id is not None:
        active = Appointment.objects.filter(
            clinic_id=OuterRef("pk"), requested_date=day,
            status__in=["pending", "confirmed", "completed"],
        ).order_by().values("clinic_id").annotate(
            total=Count("id"),
            existing=Count("id", filter=Q(patient_id=patient_id, status__in=["pending", "confirmed"])),
        )
        rows = rows.annotate(
            total=Coalesce(Subquery(active.values("total")), Value(0)),
            existing=Coalesce(Subquery(active.values("existing")), Value(0)),
        )
        fields += ["total", "existing"]
    return rows.values(*fields).order_by("pk").first()


class BookingPages(CursorPagination):
    ordering = "-id"
    page_size = 50


def parse(contract, data):
    try:
        return contract.parse(data)
    except (ValueError, TypeError, KeyError):
        raise serializers.ValidationError("Invalid booking details.")


def occupancy(appointments, patient_id):
    return appointments.filter(status__in=["pending", "confirmed", "completed"]).aggregate(
        total=Count("id"),
        existing=Count("id", filter=Q(patient_id=patient_id, status__in=["pending", "confirmed"])),
    )


def with_scheduled_position(rows):
    confirmed = Appointment.objects.alias(
        day=TruncDate("appointment_at", tzinfo=BAGHDAD),
        recorded_at=Coalesce("created_at", "appointment_at"),
    ).filter(
        clinic_id=OuterRef("clinic_id"), status="confirmed",
        appointment_at__gt=OuterRef("day_lower_bound"), appointment_at__lte=OuterRef("appointment_at"),
        day=OuterRef("service_day"),
    ).filter(
        Q(appointment_at__lt=OuterRef("appointment_at")) |
        Q(appointment_at=OuterRef("appointment_at"), recorded_at__lt=OuterRef("order_time")) |
        Q(appointment_at=OuterRef("appointment_at"), recorded_at=OuterRef("order_time"), pk__lt=OuterRef("pk"))
    )
    earlier_count = confirmed.order_by().values("clinic_id").annotate(total=Count("pk")).values("total")
    return rows.alias(
        service_day=TruncDate("appointment_at", tzinfo=BAGHDAD),
        day_lower_bound=F("appointment_at") - timedelta(days=1),
        order_time=Coalesce("created_at", "appointment_at"),
    ).annotate(patients_ahead=Case(
        When(status="confirmed", appointment_at__isnull=False,
             then=Coalesce(Subquery(earlier_count), Value(0))),
        output_field=IntegerField(),
    ))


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
        rows = booking_payload_rows(Appointment.objects.filter(scope)).annotate(
            queue_status=F("queueentry__status"),
        )
        if account.role == "patient":
            rows = with_scheduled_position(rows)
        else:
            rows = rows.annotate(
                patient_age=F("patient__age"), patient_governorate=F("patient__governorate"),
                provider_specialty=Coalesce("clinic__specialty__name_ar", "clinic__specialty_name"),
                center_name=Coalesce("clinic__center__centerprofile__name", "clinic__center__full_name"),
            )
        return pages.get_paginated_response(BookingData(pages.paginate_queryset(rows, request), many=True).data)

    @transaction.atomic
    def post(self, request):
        if not PatientOnly().has_permission(request, self):
            raise PermissionDenied()
        lock_active_patient(request)
        return self.create(request)

    @replayable_creation("booking")
    def create(self, request):
        item = parse(BookingRequest, request.data)
        clinic = Clinic.objects.select_for_update(of=("self",)).filter(available("doctor__"), pk=item.doctor_id,
            center_id=item.center_id, doctor__is_active=True,
            doctor__role="doctor" if item.kind == "doctor" else "center_doctor")
        if item.kind == "center":
            clinic = clinic.filter(available("center__"), center__role="medical_center")
        clinic = clinic.select_related("doctor").only(
            "doctor_id", "center_id", "daily_limit", "doctor__full_name").first()
        if not clinic:
            raise NotFound()
        schedule = locked_clinic_schedule(clinic.pk, item.day, request.user.pk)
        if schedule is None:
            raise NotFound()
        if not schedule["shifts"]:
            return Response({"detail": "Clinic closed."}, status.HTTP_409_CONFLICT)
        capacity = clinic.daily_limit if schedule["capacity"] is None else schedule["capacity"]
        if schedule["existing"] or schedule["total"] >= capacity:
            return Response({"detail": "Booking unavailable."}, status.HTTP_409_CONFLICT)
        row = Appointment.objects.create(patient=request.user, clinic=clinic, requested_date=item.day,
                                         notes=item.notes)
        for uid in {clinic.doctor_id, clinic.center_id} - {None}:
            enqueue(Notice.objects.create(recipient_id=uid, body="طلب حجز جديد"))
        return Response(BookingData(row).data, status.HTTP_201_CREATED)


class Decide(APIView):
    @transaction.atomic
    def post(self, request):
        item = parse(BookingDecision, request.data)
        account = request.user
        if item.action == "cancel" and account.role == "admin" and account.is_active:
            scope = Q()
        elif item.action == "cancel" and account.role == "patient":
            scope = Q(patient=account)
        elif item.action != "cancel" and account.role in ("doctor", "center_doctor"):
            scope = Q(clinic__doctor=account)
        else:
            raise PermissionDenied()
        row = booking_payload_rows(Appointment.objects.select_for_update(of=("self",)).filter(
            scope, pk=item.appointment_id, clinic__center__isnull=item.kind == "doctor")).first()
        if not row:
            raise NotFound()
        transitions = {"confirm": ({"pending"}, "confirmed"), "reject": ({"pending"}, "rejected"),
                       "reschedule": ({"confirmed"}, "confirmed"), "complete": ({"confirmed"}, "completed"),
                       "cancel": ({"pending", "confirmed"}, "cancelled")}
        allowed, target = transitions[item.action]
        if row.status not in allowed:
            return Response({"detail": "Invalid transition."}, status.HTTP_409_CONFLICT)
        if item.action == "complete" and (row.appointment_at is None or row.appointment_at > datetime.now(BAGHDAD)):
            return Response({"detail": "Appointment has not occurred."}, status.HTTP_409_CONFLICT)
        if item.appointment_at:
            stamp = datetime.fromisoformat(item.appointment_at)
            local = stamp.astimezone(BAGHDAD)
            today = datetime.now(BAGHDAD).date()
            if local.date() != row.requested_date or not today <= local.date() <= today + timedelta(days=2):
                return Response({"detail": "Time outside clinic hours."}, status.HTTP_409_CONFLICT)
            clinic = Clinic.objects.select_for_update().get(pk=row.clinic_id)
            shifts = clinic.shift_set.filter(is_available=True, weekday=local.isoweekday() % 7)
            schedule = shifts.aggregate(
                matches=Count("id", filter=Q(starts__lte=local.time(), ends__gt=local.time())),
                capacity=Min("daily_limit"),
            )
            if not schedule["matches"]:
                return Response({"detail": "Time outside clinic hours."}, status.HTTP_409_CONFLICT)
            others = Appointment.objects.filter(clinic=clinic, requested_date=local.date()).exclude(pk=row.pk)
            occupied = occupancy(others, row.patient_id)
            capacity = clinic.daily_limit if schedule["capacity"] is None else schedule["capacity"]
            if occupied["total"] >= capacity or occupied["existing"]:
                return Response({"detail": "Booking unavailable."}, status.HTTP_409_CONFLICT)
            row.appointment_at = stamp
        row.status = target
        row.rejection_reason = item.rejection_reason
        if item.action == "cancel":
            row.cancellation_reason = item.cancellation_reason or ""
        row.save(update_fields=["status", "appointment_at", "requested_date", "rejection_reason", "cancellation_reason"])
        if item.action == "complete":
            QueueEntry.objects.filter(appointment=row, status__in=["waiting", "called"]).update(status="completed")
        if item.action == "cancel":
            QueueEntry.objects.filter(appointment=row, status__in=["waiting", "called"]).update(status="cancelled")
            body = ("ألغت الإدارة موعد الحجز" if account.role == "admin"
                    else "ألغى المراجع موعد الحجز")
            notices = [Notice(recipient_id=uid, body=body)
                       for uid in {row.clinic.doctor_id, row.clinic.center_id} - {None}]
            notices.append(Notice(recipient_id=row.patient_id, body="تم إلغاء موعدك"))
            # Both notices and their deliveries remain in the booking transaction.
            enqueue_many(Notice.objects.bulk_create(notices))
        if item.action in ("confirm", "reschedule"):
            when = row.appointment_at.astimezone(BAGHDAD).strftime("%Y-%m-%d %H:%M")
            enqueue(Notice.objects.create(
                recipient_id=row.patient_id,
                body=f"تم تأكيد موعدك: {when} بتوقيت بغداد. يرجى الحضور قبل 10 دقائق.",
            ))
        return Response(BookingData(row).data)


class ShiftData(serializers.Serializer):
    daily_limit = serializers.IntegerField(min_value=1, allow_null=True, required=False)
    is_available = serializers.BooleanField(required=False)
    weekday = serializers.IntegerField(min_value=0, max_value=6)
    starts = serializers.TimeField()
    ends = serializers.TimeField()


def owned_clinics(account):
    owner = {"center": account} if account.role == "medical_center" else {"doctor": account}
    return Clinic.objects.filter(doctor__is_active=True, **owner)


class ManagedClinicPages(CursorPagination):
    ordering = "doctor_id"
    page_size = 50


class ManagedClinics(APIView):
    def get(self, request):
        require(request, "doctor", "center_doctor", "medical_center")
        pages = ManagedClinicPages()
        rows = owned_clinics(request.user)
        fields = ["doctor_id", "doctor__full_name"]
        if request.query_params.get("summary") == "1":
            today = datetime.now(BAGHDAD).date()
            rows = rows.annotate(
                today_patients=Count("appointment__patient_id", distinct=True, filter=Q(
                    appointment__requested_date=today, appointment__status__in=["pending", "confirmed", "completed"])),
                pending_count=Count("appointment", filter=Q(appointment__status="pending")),
                completed_today=Count("appointment", filter=Q(
                    appointment__requested_date=today, appointment__status="completed")),
            )
            fields += ["consultation_fee", "today_patients", "pending_count", "completed_today"]
        clinics = pages.paginate_queryset(rows.values(*fields), request)
        return pages.get_paginated_response(clinics)


class Schedules(APIView):
    def get(self, request, pk):
        rows = Clinic.objects.filter(pk=pk, doctor__is_active=True)
        owner = Q(doctor_id=request.user.pk) | Q(center_id=request.user.pk)
        bookable = available("doctor__") & (Q(center__isnull=True) | available("center__"))
        clinic = rows.filter(owner | bookable).first()
        if not clinic:
            raise NotFound()
        data = {"daily_limit": clinic.daily_limit,
                "shifts": ShiftData(clinic.shift_set.order_by("weekday", "starts"), many=True).data}
        if request.user.role == "patient":
            days = []
            today = datetime.now(BAGHDAD).date()
            for day in (today, today + timedelta(days=1), today + timedelta(days=2)):
                schedule = clinic.shift_set.filter(
                    is_available=True, weekday=day.isoweekday() % 7,
                ).aggregate(shifts=Count("id"), capacity=Min("daily_limit"))
                occupied = occupancy(Appointment.objects.filter(clinic=clinic, requested_date=day), request.user.pk)
                capacity = clinic.daily_limit if schedule["capacity"] is None else schedule["capacity"]
                state = ("closed" if not schedule["shifts"] else "existing" if occupied["existing"]
                         else "full" if occupied["total"] >= capacity else "available")
                days.append({"day": day.isoformat(), "status": state})
            data["booking_days"] = days
        return Response(data)

    @transaction.atomic
    def put(self, request, pk):
        from .models import Shift
        clinic = Clinic.objects.select_for_update().filter(pk=pk).first()
        if not clinic:
            raise NotFound()
        if not (request.user.pk == clinic.doctor_id and request.user.role in ("doctor", "center_doctor")):
            raise PermissionDenied()
        data = request.data
        if not isinstance(data, dict) or not isinstance(data.get("shifts"), list) or len(data["shifts"]) > 70:
            raise serializers.ValidationError("Invalid weekly schedule.")
        limit = data.get("daily_limit")
        if type(limit) is not int or not 1 <= limit <= 1000:
            raise serializers.ValidationError("Invalid daily limit.")
        form = ShiftData(data=data["shifts"], many=True)
        form.is_valid(raise_exception=True)
        end_by_day = {}
        rows = []
        for shift in sorted(form.validated_data, key=lambda s: (s["weekday"], s["starts"])):
            day, start, end = shift["weekday"], shift["starts"], shift["ends"]
            if start >= end or (day in end_by_day and start < end_by_day[day]):
                raise serializers.ValidationError("Invalid or overlapping shift.")
            end_by_day[day] = end
            rows.append(Shift(clinic=clinic, **shift))
        clinic.daily_limit = limit
        clinic.save(update_fields=["daily_limit"])
        clinic.shift_set.all().delete()
        Shift.objects.bulk_create(rows)
        return Response(status=204)
