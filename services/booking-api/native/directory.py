from datetime import timedelta
from django.db import transaction
from django.db.models import F, Q, Value
from django.db.models.functions import ACos, Cos, Greatest, Least, Radians, Sin
from django.utils import timezone
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView
from .care import one, read, require
from .models import Account, Appointment, Contact, ProviderLocation
from .views import identifier


class Point(serializers.Serializer):
    latitude = serializers.FloatField(min_value=-90, max_value=90)
    longitude = serializers.FloatField(min_value=-180, max_value=180)


def available(prefix):
    today = timezone.localdate()
    return Q(**{prefix+"is_active": True}) & (Q(**{prefix+"membership__isnull": True}) |
        Q(**{prefix+"membership__starts__lte": today, prefix+"membership__ends__gte": today}))


class Locations(APIView):
    def get(self, request):
        require(request, "admin")
        rows = Account.objects.filter(role__in=["doctor", "medical_center"]).order_by("full_name", "pk")
        return Response(list(rows.values("id", "role", "full_name", "providerlocation__latitude", "providerlocation__longitude")[:200]))

    def put(self, request, pk):
        require(request, "admin")
        provider = one(Account.objects, pk=pk, role__in=["doctor", "medical_center"])
        ProviderLocation.objects.update_or_create(account=provider, defaults=read(Point, request))
        return Response(status=204)


class Nearby(APIView):
    def post(self, request):
        require(request, "patient")
        point = read(Point, request)
        lat, lon = point["latitude"], point["longitude"]
        rows = ProviderLocation.objects.filter(available("account__"), latitude__range=(lat-2, lat+2),
                                               longitude__range=(lon-3, lon+3))
        angle = (Sin(Radians(Value(lat)))*Sin(Radians(F("latitude"))) +
                 Cos(Radians(Value(lat)))*Cos(Radians(F("latitude")))*Cos(Radians(F("longitude")-lon)))
        rows = rows.annotate(distance_km=6371.0*ACos(Least(1.0, Greatest(-1.0, angle))))
        return Response(list(rows.order_by("distance_km", "account_id").values(
            "account_id", "account__full_name", "account__role", "distance_km")[:50]))


class Reminders(APIView):
    def get(self, request):
        require(request, "patient")
        now = timezone.now()
        rows = Appointment.objects.filter(available("clinic__doctor__"), patient=request.user, status="confirmed",
            appointment_at__gt=now, appointment_at__lte=now+timedelta(days=1)).filter(
                Q(clinic__center__isnull=True) | available("clinic__center__"))
        return Response(list(rows.order_by("appointment_at").values("id", "appointment_at", "clinic__doctor__full_name")[:30]))


class PhoneForm(serializers.Serializer):
    phone = serializers.RegexField(r"^\+?[0-9][0-9 ()-]{4,30}$")


class Phones(APIView):
    def get(self, request, pk=None):
        if pk is not None:
            require(request, "admin")
        account = one(Account.objects, pk=pk or request.user.pk)
        contact = Contact.objects.filter(pk=account.pk).first()
        return Response({"phone": contact.phone if contact else account.username if account.role == "patient" else None})

    @transaction.atomic
    def put(self, request, pk):
        require(request, "admin")
        account = one(Account.objects.select_for_update(), pk=pk)
        phone = read(PhoneForm, request)["phone"]
        if account.role == "patient":
            from .views import Registration
            phone = identifier(Registration().fields["phone"].run_validation(phone))
            from django.db import IntegrityError
            try:
                with transaction.atomic():
                    account.username = phone
                    account.save(update_fields=["username"])
            except IntegrityError:
                return Response(status=409)
        Contact.objects.update_or_create(account=account, defaults={"phone": phone})
        return Response(status=204)
