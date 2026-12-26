from datetime import timedelta
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as PasswordError
from django.db import IntegrityError, transaction
from django.db.models import F
from django.utils import timezone
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from .care import Pages, one, read, require
from .provider_credentials import can_activate
from .models import Account, Contact, HomeProvider, Membership


class ServiceList(serializers.ListField):
    def __init__(self, **kwargs):
        super().__init__(
            child=serializers.CharField(max_length=180),
            max_length=100,
            **kwargs,
        )

    def to_internal_value(self, data):
        values = super().to_internal_value(data)
        if len(values) != len(set(values)):
            raise serializers.ValidationError("Duplicate services.")
        return values


class ProviderForm(serializers.Serializer):
    services = ServiceList(required=False, default=list)
    display_name = serializers.CharField(min_length=2, max_length=150)
    email = serializers.EmailField(max_length=150)
    password = serializers.CharField(min_length=10, max_length=128, trim_whitespace=False)
    phone = serializers.RegexField(r"^(?:07\d{9}|\+?9647\d{9})$")
    governorate = serializers.CharField(max_length=80)
    kind = serializers.ChoiceField(choices=["laboratory", "male", "female"])


class ApprovalForm(serializers.Serializer):
    approved = serializers.BooleanField(required=False)
    services = ServiceList(required=False)

    def validate(self, data):
        if not data:
            raise serializers.ValidationError("No changes supplied.")
        return data


class ProviderAdmin(APIView):
    def get(self, request):
        require(request, "admin")
        rows = HomeProvider.objects.filter(account__archived_at__isnull=True).annotate(display_name=F("account__full_name"),
            governorate=F("account__governorate"), phone=F("account__contact__phone"),
            approved=F("account__is_active"), subscription_started_at=F("account__membership__starts"),
            subscription_expires_at=F("account__membership__ends")).values("account_id", "display_name",
            "governorate", "phone", "approved", "subscription_started_at", "subscription_expires_at", "services")
        kind = request.query_params.get("kind")
        if kind == "laboratory":
            rows = rows.filter(kind="lab")
        elif kind == "nursing":
            rows = rows.filter(kind__in=("nurse_male", "nurse_female"))
        elif kind:
            raise serializers.ValidationError({"kind": "Unknown provider category."})
        pages = Pages()
        pages.ordering = "account_id"
        return pages.get_paginated_response(pages.paginate_queryset(rows, request))

    def post(self, request):
        require(request, "admin")
        data = read(ProviderForm, request)
        email = data["email"].lower()
        account = Account(username=email, email=email, role="home_service_provider", is_active=False,
                          full_name=data["display_name"], governorate=data["governorate"])
        try:
            validate_password(data["password"], account)
        except PasswordError as exc:
            raise serializers.ValidationError({"password": exc.messages})
        account.set_password(data["password"])
        kind = {"laboratory": "lab", "male": "nurse_male", "female": "nurse_female"}[data["kind"]]
        try:
            with transaction.atomic():
                account.save(force_insert=True)
                HomeProvider.objects.create(account=account, kind=kind, services=data["services"])
                Contact.objects.create(account=account, phone="0" + data["phone"][-10:])
        except IntegrityError:
            return Response(status=409)
        return Response({"id": account.pk}, status=201)

    @transaction.atomic
    def patch(self, request, pk):
        require(request, "admin")
        data = read(ApprovalForm, request)
        account = one(Account.objects.select_for_update(), pk=pk, role="home_service_provider",
                      homeprovider__isnull=False, archived_at__isnull=True)
        if "approved" in data:
            if data["approved"] and not account.has_usable_password():
                raise serializers.ValidationError("Complete the invitation first.")
            if data["approved"] and not can_activate(account):
                return Response({"detail": "يجب اعتماد الترخيص المهني الساري من إدارة الحسابات أولاً."}, status=409)
            account.set_portal_access(data["approved"])
        if "services" in data:
            HomeProvider.objects.filter(pk=pk).update(services=data["services"])
        return Response(status=204)


class Renew(APIView):
    @transaction.atomic
    def post(self, request, pk):
        require(request, "admin")
        provider = one(HomeProvider.objects.select_for_update(), pk=pk, account__archived_at__isnull=True)
        today = timezone.localdate()
        previous = Membership.objects.select_for_update().filter(pk=pk).first()
        base = max(today, previous.ends) if previous else today
        starts = previous.starts if previous and previous.ends >= today else today
        Membership.objects.update_or_create(account_id=provider.pk,
            defaults={"starts": starts, "ends": base + timedelta(days=30)})
        return Response(status=204)
