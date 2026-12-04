from .push import enqueue
from datetime import datetime, timedelta
from django.db import IntegrityError, transaction
from django.db.models import Case, Count, F, IntegerField, OuterRef, Q, Subquery, Value, When
from django.db.models.functions import Coalesce, TruncDate
from django.utils.timezone import localdate
from rest_framework import serializers
from rest_framework.exceptions import APIException, NotFound, PermissionDenied, ValidationError
from rest_framework.pagination import CursorPagination
from rest_framework.response import Response
from rest_framework.views import APIView
from booking.contracts import BAGHDAD
from .models import (ACTIVE_HOME_QUEUE_STATES, Account, ChatMessage, EmergencyChat, HomeProvider, HomeRequest,
                     Notice, Offer, RepSlot, RepVisit, Ticket)


def require(request, *roles):
    if request.user.role not in roles:
        raise PermissionDenied()


def read(form, request):
    serializer = form(data=request.data)
    serializer.is_valid(raise_exception=True)
    return serializer.validated_data


class Pages(CursorPagination):
    page_size = 50
    ordering = "-id"


def listing(request, rows, *columns):
    pages = Pages()
    result = pages.paginate_queryset(rows.values(*columns), request)
    return pages.get_paginated_response(result)


def one(rows, **criteria):
    row = rows.filter(**criteria).first()
    if row is None:
        raise NotFound()
    return row


class SlotForm(serializers.Serializer):
    starts = serializers.TimeField()
    ends = serializers.TimeField()
    capacity = serializers.IntegerField(min_value=1, max_value=30)


class Slots(APIView):
    def get(self, request):
        require(request, "doctor", "representative")
        rows = RepSlot.objects.filter(is_open=True, day=datetime.now(BAGHDAD).date(), doctor__is_active=True)
        if request.user.role == "doctor":
            rows = rows.filter(doctor=request.user)
        rows = rows.annotate(doctor_name=F("doctor__full_name"), specialty=F("doctor__clinic__specialty_name"),
                             qualification=F("doctor__clinic__qualification"))
        return listing(request, rows, "id", "doctor_id", "day", "starts", "ends", "capacity",
                       "doctor_name", "specialty", "qualification")

    def post(self, request):
        require(request, "doctor")
        data = read(SlotForm, request)
        if data["starts"] >= data["ends"]:
            raise ValidationError("Invalid hours.")
        row = RepSlot.objects.create(doctor=request.user, day=datetime.now(BAGHDAD).date(), **data)
        return Response({"id": row.pk}, 201)


class VisitForm(serializers.Serializer):
    slot = serializers.IntegerField(min_value=1)
    notes = serializers.CharField(max_length=500, required=False, allow_blank=True)


class VisitDecision(serializers.Serializer):
    status = serializers.ChoiceField(choices=["approved", "rejected"])
    entry_time = serializers.TimeField(required=False)


class Visits(APIView):
    def get(self, request):
        require(request, "doctor", "representative")
        rows = RepVisit.objects.filter(doctor=request.user) if request.user.role == "doctor" else (
            RepVisit.objects.filter(representative=request.user))
        rows = rows.annotate(doctor_name=F("doctor__full_name"), starts=F("slot__starts"), ends=F("slot__ends"))
        columns = ("id", "slot_id", "doctor_id", "representative_id", "day", "status",
                   "entry_time", "notes", "doctor_name", "starts", "ends")
        if request.user.role == "doctor":
            rows = rows.annotate(
                representative_name=F("representative__full_name"),
                representative_age=F("representative__age"),
                governorate=F("representative__governorate"),
                employer_name=F("representative__representativeprofile__employer_name"),
                employer_type=F("representative__representativeprofile__employer_type"),
                capacity=F("slot__capacity"),
            )
            columns += ("representative_name", "representative_age", "governorate",
                        "employer_name", "employer_type", "capacity")
        return listing(request, rows, *columns)

    @transaction.atomic
    def post(self, request):
        require(request, "representative")
        data = read(VisitForm, request)
        slot = one(RepSlot.objects.select_for_update(of=("self",)), pk=data["slot"], is_open=True,
                   day=datetime.now(BAGHDAD).date(), doctor__is_active=True)
        if slot.repvisit_set.exclude(status="rejected").count() >= slot.capacity:
            return Response({"detail": "Slot full."}, 409)
        try:
            with transaction.atomic():
                row = RepVisit.objects.create(representative=request.user, day=slot.day, doctor_id=slot.doctor_id, slot=slot, notes=data.get("notes", ""))
        except IntegrityError:
            return Response({"detail": "Already booked today."}, 409)
        return Response({"id": row.pk}, 201)

    @transaction.atomic
    def patch(self, request, pk):
        require(request, "doctor")
        data = read(VisitDecision, request)
        row = one(RepVisit.objects.select_for_update(), pk=pk, doctor=request.user, day=datetime.now(BAGHDAD).date())
        if row.status != "pending":
            return Response(status=409)
        entry = data.get("entry_time")
        if data["status"] == "approved" and (entry is None or not row.slot.starts <= entry <= row.slot.ends):
            raise ValidationError("An entry time within the slot is required.")
        row.entry_time = entry if data["status"] == "approved" else None
        row.status = data["status"]
        row.save(update_fields=["entry_time", "status"])
        if row.status == "approved":
            enqueue(Notice.objects.create(recipient_id=row.representative_id, title="موعد زيارة المندوب",
                                          body=f"تم تحديد وقت دخول زيارتك: {row.entry_time:%H:%M}"))
        return Response(status=204)


class Providers(APIView):
    def get(self, request):
        require(request, "patient")
        from .directory import available
        rows = HomeProvider.objects.filter(available("account__"), account__role="home_service_provider")
        pages = Pages()
        pages.ordering = "account_id"
        rows = rows.values("account_id", "kind", "account__full_name", "account__governorate")
        return pages.get_paginated_response(pages.paginate_queryset(rows, request))


class HomeForm(serializers.Serializer):
    provider = serializers.UUIDField()
    contact_phone = serializers.CharField(max_length=32, required=False)
    address = serializers.CharField(max_length=500, required=False)
    description = serializers.CharField(max_length=4000)
    latitude = serializers.DecimalField(9, 6, min_value=-90, max_value=90, required=False)
    longitude = serializers.DecimalField(9, 6, min_value=-180, max_value=180, required=False)

    def validate(self, data):
        if ("latitude" in data) != ("longitude" in data) or ("latitude" not in data and not data.get("address")):
            raise ValidationError("A location or address is required.")
        return data


class ProgressForm(serializers.Serializer):
    status = serializers.ChoiceField(choices=["accepted", "rejected", "quoted", "en_route", "arrived", "completed", "results_ready"])
    arrival = serializers.DateTimeField(required=False)
    quoted_price = serializers.IntegerField(min_value=0, required=False)
    result = serializers.CharField(max_length=8000, required=False)


class Home(APIView):
    def get(self, request):
        require(request, "patient", "home_service_provider")
        criteria = {"patient": request.user} if request.user.role == "patient" else {"provider_id": request.user.pk}
        rows = HomeRequest.objects.filter(**criteria).annotate(
            patient_name=F("patient__full_name"), provider_name=F("provider__account__full_name"),
            provider_kind=F("provider__kind"))
        columns = (
            "id", "patient_id", "provider_id", "patient_name", "provider_name", "provider_kind",
            "description", "latitude", "longitude", "status", "arrival", "result",
            "quoted_price", "contact_phone", "address",
        )
        if request.user.role != "patient":
            return listing(request, rows, *columns)

        # Count only positions within the same provider and Baghdad service date.
        # The one-day lower bound keeps the index scan within nearby appointments.
        ahead = HomeRequest.objects.alias(arrival_day=TruncDate("arrival", tzinfo=BAGHDAD)).filter(
            provider_id=OuterRef("provider_id"), status__in=ACTIVE_HOME_QUEUE_STATES,
            arrival__gt=OuterRef("oldest_arrival"),
            arrival__lte=OuterRef("arrival"),
            arrival_day=OuterRef("service_day"),
        ).filter(Q(arrival__lt=OuterRef("arrival")) | Q(arrival=OuterRef("arrival"), pk__lt=OuterRef("pk")))
        count_ahead = ahead.order_by().values("provider_id").annotate(total=Count("pk")).values("total")
        rows = rows.alias(
            service_day=TruncDate("arrival", tzinfo=BAGHDAD),
            oldest_arrival=F("arrival") - timedelta(days=1),
        ).annotate(patients_ahead=Case(
            When(status__in=ACTIVE_HOME_QUEUE_STATES, arrival__isnull=False,
                 then=Coalesce(Subquery(count_ahead), Value(0))),
            output_field=IntegerField(),
        ))
        return listing(request, rows, *columns, "patients_ahead")

    def post(self, request):
        require(request, "patient")
        data = read(HomeForm, request)
        from .directory import available
        provider = one(HomeProvider.objects.filter(available("account__")), pk=data.pop("provider"),
                       account__role="home_service_provider")
        row = HomeRequest.objects.create(patient=request.user, provider=provider, **data)
        return Response({"id": row.pk}, 201)

    @transaction.atomic
    def patch(self, request, pk):
        require(request, "home_service_provider")
        data = read(ProgressForm, request)
        row = one(HomeRequest.objects.select_for_update(), pk=pk, provider_id=request.user.pk)
        next_state = data["status"]
        if next_state not in {"pending": ["accepted", "rejected", "quoted"], "accepted": ["completed"],
                              "confirmed": ["en_route"], "en_route": ["arrived"], "arrived": ["completed"],
                              "completed": ["results_ready"]}.get(row.status, []):
            return Response(status=409)
        if next_state == "quoted":
            if "quoted_price" not in data:
                raise ValidationError("Quote required.")
            row.quoted_price = data["quoted_price"]
        if next_state in ("accepted", "quoted"):
            if not data.get("arrival"):
                raise ValidationError("Arrival time required.")
            row.arrival = data["arrival"]
        if next_state == "results_ready" and row.provider.kind != "lab":
            raise ValidationError("Lab provider required.")
        if next_state == "results_ready" or (next_state == "completed" and row.status == "accepted" and row.provider.kind == "lab"):
            if not data.get("result") and not row.homedocument_set.filter(kind="result").exists():
                raise ValidationError("Lab result required.")
            row.result = data.get("result", "")
        row.status = next_state
        row.save(update_fields=["status", "arrival", "result", "quoted_price"])
        return Response(status=204)


class EmergencyUnavailable(APIException):
    status_code = 503
    default_detail = "خدمة محادثة الطوارئ غير متاحة حالياً."
    default_code = "emergency_unavailable"


def require_emergency_availability():
    today = localdate()
    eligible = Account.objects.filter(role="emergency_doctor", is_active=True).filter(
        Q(membership__isnull=True) | Q(membership__starts__lte=today, membership__ends__gte=today)
    )
    if not eligible.exists():
        raise EmergencyUnavailable()


class Chats(APIView):
    def get(self, request):
        require(request, "patient", "emergency_doctor")
        rows = EmergencyChat.objects.filter(patient=request.user) if request.user.role == "patient" else (
            EmergencyChat.objects.filter(Q(doctor__isnull=True) | Q(doctor=request.user)))
        from django.db.models import F
        rows = rows.annotate(patient_name=F("patient__full_name"))
        return listing(request, rows, "id", "created_at", "doctor_id", "visitor_name", "patient_name")

    def post(self, request):
        require(request, "patient")
        require_emergency_availability()
        return Response({"id": EmergencyChat.objects.create(patient=request.user).pk}, 201)


class TextForm(serializers.Serializer):
    body = serializers.CharField(max_length=2000)


class Messages(APIView):
    def scoped(self, request, pk, lock=False):
        require(request, "patient", "emergency_doctor")
        rows = EmergencyChat.objects.select_for_update() if lock else EmergencyChat.objects.all()
        if request.user.role == "patient":
            rows = rows.filter(patient=request.user)
        else:
            rows = rows.filter(doctor=request.user)
        return one(rows, pk=pk)

    @transaction.atomic
    def put(self, request, pk):
        require(request, "emergency_doctor")
        row = one(EmergencyChat.objects.select_for_update(), pk=pk)
        if row.doctor_id and row.doctor_id != request.user.pk:
            raise NotFound()
        row.doctor = request.user
        row.save(update_fields=["doctor"])
        return Response(status=204)

    def get(self, request, pk):
        row = self.scoped(request, pk)
        from django.db.models import F
        rows = ChatMessage.objects.filter(chat=row).annotate(attachment_mime=F("image__mime"))
        return listing(request, rows, "id", "author_id", "sender_name", "sender_type", "body", "created_at", "attachment_mime")

    @transaction.atomic
    def post(self, request, pk):
        row = self.scoped(request, pk, lock=True)
        data = read(TextForm, request)
        msg = ChatMessage.objects.create(chat=row, author=request.user, **data)
        return Response({"id": msg.pk}, 201)

    @transaction.atomic
    def delete(self, request, pk):
        require(request, "emergency_doctor")
        self.scoped(request, pk, lock=True).delete()
        return Response(status=204)


class OfferForm(TextForm):
    body = serializers.CharField(max_length=4000)
    audience = serializers.ChoiceField(choices=["doctor", "center"])


class Offers(APIView):
    def get(self, request):
        require(request, "patient", "admin", "doctor", "medical_center")
        rows = Offer.objects.all()
        if request.user.role in ("doctor", "medical_center"):
            rows = rows.filter(audience="doctor" if request.user.role == "doctor" else "center")
        if "audience" in request.query_params:
            rows = rows.filter(audience=request.query_params["audience"])
        return listing(request, rows, "id", "body", "audience", "created_at")

    @transaction.atomic
    def post(self, request):
        require(request, "admin")
        row = Offer.objects.create(**read(OfferForm, request))
        enqueue(Notice.objects.create(audience="patient", body=row.body))
        return Response({"id": row.pk}, 201)


class TicketForm(TextForm):
    subject = serializers.CharField(max_length=120)


class Tickets(APIView):
    def get(self, request):
        rows = Ticket.objects.all() if request.user.role == "admin" else Ticket.objects.filter(owner=request.user)
        return listing(request, rows, "id", "subject", "body", "reply")

    def post(self, request):
        row = Ticket.objects.create(owner=request.user, **read(TicketForm, request))
        return Response({"id": row.pk}, 201)

    def patch(self, request, pk):
        require(request, "admin")
        row = one(Ticket.objects, pk=pk)
        row.reply = read(TextForm, request)["body"]
        row.save(update_fields=["reply"])
        return Response(status=204)

class HomeDecision(APIView):
    @transaction.atomic
    def post(self, request, pk):
        require(request, "patient")
        row = one(HomeRequest.objects.select_for_update(), pk=pk, patient=request.user)
        state = request.data.get("status")
        if state == "confirmed" and row.status == "quoted":
            if row.arrival is None:
                return Response(status=409)
            if not row.address and (row.latitude is None or row.longitude is None):
                raise ValidationError("Visit location required.")
        elif state != "cancelled" or row.status not in ("pending", "quoted", "confirmed"):
            return Response(status=409)
        row.status = state
        row.save(update_fields=["status"])
        return Response(status=204)
