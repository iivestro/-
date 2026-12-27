"""Home service providers, requests, progress, and patient decisions."""
from datetime import timedelta

from django.db import transaction
from django.utils import timezone
from django.db.models import Case, Count, F, IntegerField, OuterRef, Q, Subquery, Value, When
from django.db.models.functions import Coalesce, TruncDate
from rest_framework import serializers
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView
from booking.contracts import BAGHDAD
from .care_common import Pages, listing, lock_active_patient, one, read, require
from .models import Account, ACTIVE_HOME_QUEUE_STATES, HomeProvider, HomeRequest, Notice
from .push import enqueue


class Providers(APIView):
    def get(self, request):
        require(request, "patient")
        from .directory import available
        rows = HomeProvider.objects.filter(available("account__"), account__role="home_service_provider")
        pages = Pages()
        pages.ordering = "account_id"
        rows = rows.values("account_id", "kind", "account__full_name", "account__governorate", "services")
        return pages.get_paginated_response(pages.paginate_queryset(rows, request))


class HomeForm(serializers.Serializer):
    provider = serializers.UUIDField()
    contact_phone = serializers.RegexField(r"^07[0-9]{9}$")
    address = serializers.CharField(max_length=500)
    description = serializers.CharField(max_length=4000, required=False, allow_blank=True, default="")
    selected_services = serializers.ListField(
        child=serializers.CharField(max_length=180),
        allow_empty=False,
        max_length=50,
    )
    latitude = serializers.DecimalField(9, 6, min_value=-90, max_value=90, required=False)
    longitude = serializers.DecimalField(9, 6, min_value=-180, max_value=180, required=False)

    def validate(self, data):
        if ("latitude" in data) != ("longitude" in data):
            raise ValidationError("Both GPS coordinates are required when sharing location.")
        return data


class ProgressForm(serializers.Serializer):
    status = serializers.ChoiceField(choices=["accepted", "rejected", "en_route", "arrived", "completed", "results_ready"])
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
            "description", "selected_services", "latitude", "longitude", "status", "arrival", "result",
            "quoted_price", "contact_phone", "address", "cancellation_reason",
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
        response = listing(request, rows, *columns, "patients_ahead")
        for item in response.data.get("results", []):
            if item.get("status") != "results_ready":
                item["result"] = ""
        return response

    @transaction.atomic
    def post(self, request):
        require(request, "patient")
        lock_active_patient(request)
        data = read(HomeForm, request)
        from .directory import available
        provider_id = data.pop("provider")
        one(Account.objects.select_for_update(), pk=provider_id, role="home_service_provider", archived_at__isnull=True)
        provider = one(HomeProvider.objects.filter(available("account__")), pk=provider_id,
                       account__role="home_service_provider")
        selected = data["selected_services"]
        if len(selected) != len(set(selected)):
            raise ValidationError("Duplicate services are not allowed.")
        if any(service not in provider.services for service in selected):
            raise ValidationError("Selected service is not available.")
        row = HomeRequest.objects.create(patient=request.user, provider=provider, **data)
        return Response({"id": row.pk}, 201)

    @transaction.atomic
    def patch(self, request, pk):
        require(request, "home_service_provider")
        data = read(ProgressForm, request)
        row = one(HomeRequest.objects.select_for_update(), pk=pk, provider_id=request.user.pk)
        next_state = data["status"]
        if next_state not in {"pending": ["accepted", "rejected"], "accepted": ["en_route"],
                              "confirmed": ["en_route"], "en_route": ["arrived"], "arrived": ["completed"],
                              "completed": ["results_ready"]}.get(row.status, []):
            return Response(status=409)
        if "quoted_price" in data:
            raise ValidationError("Price quotes are no longer supported.")
        if next_state == "accepted":
            if not data.get("arrival"):
                raise ValidationError("Arrival time required.")
            if data["arrival"] <= timezone.now():
                raise ValidationError("Arrival must be in the future.")
            row.arrival = data["arrival"]
        elif "arrival" in data:
            raise ValidationError("Arrival is only assigned on acceptance.")
        if "result" in data and next_state != "results_ready":
            raise ValidationError("Results can only be submitted on publication.")
        if next_state == "results_ready" and row.provider.kind != "lab":
            raise ValidationError("Lab provider required.")
        if next_state == "results_ready":
            if not data.get("result") and not row.homedocument_set.filter(kind="result").exists():
                raise ValidationError("Lab result required.")
            row.result = data.get("result", "")
        row.status = next_state
        row.save(update_fields=["status", "arrival", "result"])
        return Response(status=204)


class HomeDecision(APIView):
    @transaction.atomic
    def post(self, request, pk):
        require(request, "patient", "admin")
        state = request.data.get("status")
        if request.user.role == "admin":
            if state != "cancelled" or not request.user.is_active:
                return Response(status=403)
            row = one(HomeRequest.objects.select_for_update(), pk=pk)
        else:
            row = one(HomeRequest.objects.select_for_update(), pk=pk, patient=request.user)
        if state == "confirmed" and row.status == "quoted":
            if row.arrival is None:
                return Response(status=409)
            if not row.address and (row.latitude is None or row.longitude is None):
                raise ValidationError("Visit location required.")
        elif state != "cancelled" or row.status not in ("pending", "quoted", "confirmed", "accepted"):
            return Response(status=409)
        if "cancellation_reason" in request.data:
            reason = request.data["cancellation_reason"]
            if state != "cancelled" or not isinstance(reason, str) or not reason.strip() or len(reason) > 1000:
                raise ValidationError("Invalid cancellation reason.")
            row.cancellation_reason = reason.strip()
        row.status = state
        row.save(update_fields=["status", "cancellation_reason"])
        if state == "cancelled":
            enqueue(Notice.objects.create(recipient_id=row.provider_id, body="ألغت الإدارة طلب الخدمة المنزلية" if request.user.role == "admin" else "ألغى المراجع طلب الخدمة المنزلية"))
            enqueue(Notice.objects.create(recipient_id=row.patient_id, body="تم إلغاء طلب الخدمة المنزلية"))
        return Response(status=204)
