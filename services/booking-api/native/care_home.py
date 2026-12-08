"""Home service providers, requests, progress, and patient decisions."""

from datetime import timedelta
from django.db import transaction
from django.db.models import Case, Count, F, IntegerField, OuterRef, Q, Subquery, Value, When
from django.db.models.functions import Coalesce, TruncDate
from rest_framework import serializers
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView
from booking.contracts import BAGHDAD
from .care_common import Pages, listing, one, read, require
from .models import ACTIVE_HOME_QUEUE_STATES, HomeProvider, HomeRequest, Notice
from .push import enqueue


class Providers(APIView):
    def get(self, request):
        require(request, "patient")
        from .directory import available

        rows = HomeProvider.objects.filter(
            available("account__"), account__role="home_service_provider"
        )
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
        if ("latitude" in data) != ("longitude" in data) or (
            "latitude" not in data and not data.get("address")
        ):
            raise ValidationError("A location or address is required.")
        return data


class ProgressForm(serializers.Serializer):
    status = serializers.ChoiceField(
        choices=[
            "accepted",
            "rejected",
            "quoted",
            "en_route",
            "arrived",
            "completed",
            "results_ready",
        ]
    )
    arrival = serializers.DateTimeField(required=False)
    quoted_price = serializers.IntegerField(min_value=0, required=False)
    result = serializers.CharField(max_length=8000, required=False)


class Home(APIView):
    def get(self, request):
        require(request, "patient", "home_service_provider")
        criteria = (
            {"patient": request.user}
            if request.user.role == "patient"
            else {"provider_id": request.user.pk}
        )
        rows = HomeRequest.objects.filter(**criteria).annotate(
            patient_name=F("patient__full_name"),
            provider_name=F("provider__account__full_name"),
            provider_kind=F("provider__kind"),
        )
        columns = (
            "id",
            "patient_id",
            "provider_id",
            "patient_name",
            "provider_name",
            "provider_kind",
            "description",
            "latitude",
            "longitude",
            "status",
            "arrival",
            "result",
            "quoted_price",
            "contact_phone",
            "address",
            "cancellation_reason",
        )
        if request.user.role != "patient":
            return listing(request, rows, *columns)

        # Count only positions within the same provider and Baghdad service date.
        # The one-day lower bound keeps the index scan within nearby appointments.
        ahead = (
            HomeRequest.objects.alias(arrival_day=TruncDate("arrival", tzinfo=BAGHDAD))
            .filter(
                provider_id=OuterRef("provider_id"),
                status__in=ACTIVE_HOME_QUEUE_STATES,
                arrival__gt=OuterRef("oldest_arrival"),
                arrival__lte=OuterRef("arrival"),
                arrival_day=OuterRef("service_day"),
            )
            .filter(
                Q(arrival__lt=OuterRef("arrival"))
                | Q(arrival=OuterRef("arrival"), pk__lt=OuterRef("pk"))
            )
        )
        count_ahead = (
            ahead.order_by().values("provider_id").annotate(total=Count("pk")).values("total")
        )
        rows = rows.alias(
            service_day=TruncDate("arrival", tzinfo=BAGHDAD),
            oldest_arrival=F("arrival") - timedelta(days=1),
        ).annotate(
            patients_ahead=Case(
                When(
                    status__in=ACTIVE_HOME_QUEUE_STATES,
                    arrival__isnull=False,
                    then=Coalesce(Subquery(count_ahead), Value(0)),
                ),
                output_field=IntegerField(),
            )
        )
        return listing(request, rows, *columns, "patients_ahead")

    def post(self, request):
        require(request, "patient")
        data = read(HomeForm, request)
        from .directory import available

        provider = one(
            HomeProvider.objects.filter(available("account__")),
            pk=data.pop("provider"),
            account__role="home_service_provider",
        )
        row = HomeRequest.objects.create(patient=request.user, provider=provider, **data)
        return Response({"id": row.pk}, 201)

    @transaction.atomic
    def patch(self, request, pk):
        require(request, "home_service_provider")
        data = read(ProgressForm, request)
        row = one(HomeRequest.objects.select_for_update(), pk=pk, provider_id=request.user.pk)
        next_state = data["status"]
        if next_state not in {
            "pending": ["accepted", "rejected", "quoted"],
            "accepted": ["completed"],
            "confirmed": ["en_route"],
            "en_route": ["arrived"],
            "arrived": ["completed"],
            "completed": ["results_ready"],
        }.get(row.status, []):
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
        if next_state == "results_ready" or (
            next_state == "completed" and row.status == "accepted" and row.provider.kind == "lab"
        ):
            if not data.get("result") and not row.homedocument_set.filter(kind="result").exists():
                raise ValidationError("Lab result required.")
            row.result = data.get("result", "")
        row.status = next_state
        row.save(update_fields=["status", "arrival", "result", "quoted_price"])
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
        elif state != "cancelled" or row.status not in (
            "pending",
            "quoted",
            "confirmed",
            "accepted",
        ):
            return Response(status=409)
        if "cancellation_reason" in request.data:
            reason = request.data["cancellation_reason"]
            if (
                state != "cancelled"
                or not isinstance(reason, str)
                or not reason.strip()
                or len(reason) > 1000
            ):
                raise ValidationError("Invalid cancellation reason.")
            row.cancellation_reason = reason.strip()
        row.status = state
        row.save(update_fields=["status", "cancellation_reason"])
        if state == "cancelled":
            enqueue(
                Notice.objects.create(
                    recipient_id=row.provider_id, body="ألغى المراجع طلب الخدمة المنزلية"
                )
            )
            enqueue(
                Notice.objects.create(
                    recipient_id=row.patient_id, body="تم إلغاء طلب الخدمة المنزلية"
                )
            )
        return Response(status=204)
