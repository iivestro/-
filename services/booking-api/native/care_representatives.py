"""Representative visit slots, requests, and decisions."""

from datetime import datetime
from django.db import IntegrityError, transaction
from django.db.models import F
from rest_framework import serializers
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView
from booking.contracts import BAGHDAD
from .care_common import listing, one, read, require
from .models import Notice, RepSlot, RepVisit
from .push import enqueue


class SlotForm(serializers.Serializer):
    starts = serializers.TimeField()
    ends = serializers.TimeField()
    capacity = serializers.IntegerField(min_value=1, max_value=30)


class Slots(APIView):
    def get(self, request):
        require(request, "doctor", "representative")
        rows = RepSlot.objects.filter(
            is_open=True, day=datetime.now(BAGHDAD).date(), doctor__is_active=True
        )
        if request.user.role == "doctor":
            rows = rows.filter(doctor=request.user)
        rows = rows.annotate(
            doctor_name=F("doctor__full_name"),
            specialty=F("doctor__clinic__specialty_name"),
            qualification=F("doctor__clinic__qualification"),
        )
        return listing(
            request,
            rows,
            "id",
            "doctor_id",
            "day",
            "starts",
            "ends",
            "capacity",
            "doctor_name",
            "specialty",
            "qualification",
        )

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
        rows = (
            RepVisit.objects.filter(doctor=request.user)
            if request.user.role == "doctor"
            else (RepVisit.objects.filter(representative=request.user))
        )
        rows = rows.annotate(
            doctor_name=F("doctor__full_name"), starts=F("slot__starts"), ends=F("slot__ends")
        )
        columns = (
            "id",
            "slot_id",
            "doctor_id",
            "representative_id",
            "day",
            "status",
            "entry_time",
            "notes",
            "doctor_name",
            "starts",
            "ends",
        )
        if request.user.role == "doctor":
            rows = rows.annotate(
                representative_name=F("representative__full_name"),
                representative_age=F("representative__age"),
                governorate=F("representative__governorate"),
                employer_name=F("representative__representativeprofile__employer_name"),
                employer_type=F("representative__representativeprofile__employer_type"),
                capacity=F("slot__capacity"),
            )
            columns += (
                "representative_name",
                "representative_age",
                "governorate",
                "employer_name",
                "employer_type",
                "capacity",
            )
        return listing(request, rows, *columns)

    @transaction.atomic
    def post(self, request):
        require(request, "representative")
        data = read(VisitForm, request)
        slot = one(
            RepSlot.objects.select_for_update(of=("self",)),
            pk=data["slot"],
            is_open=True,
            day=datetime.now(BAGHDAD).date(),
            doctor__is_active=True,
        )
        if slot.repvisit_set.exclude(status="rejected").count() >= slot.capacity:
            return Response({"detail": "Slot full."}, 409)
        try:
            with transaction.atomic():
                row = RepVisit.objects.create(
                    representative=request.user,
                    day=slot.day,
                    doctor_id=slot.doctor_id,
                    slot=slot,
                    notes=data.get("notes", ""),
                )
        except IntegrityError:
            return Response({"detail": "Already booked today."}, 409)
        return Response({"id": row.pk}, 201)

    @transaction.atomic
    def patch(self, request, pk):
        require(request, "doctor")
        data = read(VisitDecision, request)
        row = one(
            RepVisit.objects.select_for_update(),
            pk=pk,
            doctor=request.user,
            day=datetime.now(BAGHDAD).date(),
        )
        if row.status != "pending":
            return Response(status=409)
        entry = data.get("entry_time")
        if data["status"] == "approved" and (
            entry is None or not row.slot.starts <= entry <= row.slot.ends
        ):
            raise ValidationError("An entry time within the slot is required.")
        row.entry_time = entry if data["status"] == "approved" else None
        row.status = data["status"]
        row.save(update_fields=["entry_time", "status"])
        if row.status == "approved":
            enqueue(
                Notice.objects.create(
                    recipient_id=row.representative_id,
                    title="موعد زيارة المندوب",
                    body=f"تم تحديد وقت دخول زيارتك: {row.entry_time:%H:%M}",
                )
            )
        return Response(status=204)
