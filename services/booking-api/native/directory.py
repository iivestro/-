from datetime import timedelta
from urllib.parse import urlsplit
from django.conf import settings
from django.core.cache import cache
from django.db import transaction
from django.db.models import Case, F, FloatField, Q, Value, When
from django.db.models.functions import ACos, Coalesce, Cos, Greatest, Least, Radians, Sin
from django.utils import timezone
from redis import RedisError
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView
from .care import one, read, require
from .provider_credentials import can_activate, reviewed_accounts
from .models import Account, Appointment, Contact, Membership, ProviderLocation, RepresentativeProfile
from .views import identifier


class Point(serializers.Serializer):
    latitude = serializers.FloatField(min_value=-90, max_value=90)
    longitude = serializers.FloatField(min_value=-180, max_value=180)


def available(prefix):
    today = timezone.localdate()
    eligible = Q(**{prefix+"is_active": True}) & (Q(**{prefix+"membership__isnull": True}) |
        Q(**{prefix+"membership__starts__lte": today, prefix+"membership__ends__gte": today}))
    if settings.HADER_REQUIRE_PROVIDER_CREDENTIALS:
        current = reviewed_accounts().filter(credential_verified=True, credential_expires__gte=today)
        eligible &= Q(**{prefix+"pk__in": current.values("pk")})
    return eligible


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
        if request.query_params.get("kind") == "doctors":
            from .models import Clinic
            clinics = Clinic.objects.filter(available("doctor__")).filter(
                Q(doctor__role="doctor", center__isnull=True) |
                (Q(doctor__role="center_doctor", center__role="medical_center") & available("center__"))
            ).annotate(
                public_latitude=Case(When(center__isnull=True, then=F("doctor__providerlocation__latitude")),
                                     default=F("center__providerlocation__latitude"), output_field=FloatField()),
                public_longitude=Case(When(center__isnull=True, then=F("doctor__providerlocation__longitude")),
                                      default=F("center__providerlocation__longitude"), output_field=FloatField()),
                public_specialty=Coalesce("specialty__name_ar", "specialty_name"),
                center_name=Coalesce("center__centerprofile__name", "center__full_name"),
                center_address=F("center__centerprofile__address"),
            ).filter(public_latitude__range=(lat-2, lat+2), public_longitude__range=(lon-3, lon+3))
            angle = (Sin(Radians(Value(lat)))*Sin(Radians(F("public_latitude"))) +
                     Cos(Radians(Value(lat)))*Cos(Radians(F("public_latitude")))*Cos(Radians(F("public_longitude")-lon)))
            clinics = clinics.annotate(distance_km=6371.0*ACos(Least(1.0, Greatest(-1.0, angle))))
            return Response([{
                "account_id": clinic["doctor_id"], "account__full_name": clinic["doctor__full_name"],
                "account__role": clinic["doctor__role"], "center_id": clinic["center_id"],
                "specialty": clinic["public_specialty"], "latitude": clinic["public_latitude"],
                **{field: clinic[field] for field in ("qualification", "bio", "experience_years",
                    "consultation_fee", "practice__name", "practice__address", "center_name", "center_address")},
                "longitude": clinic["public_longitude"], "distance_km": clinic["distance_km"],
            } for clinic in clinics.order_by("distance_km", "doctor_id").values(
                "doctor_id", "doctor__full_name", "doctor__role", "center_id", "public_specialty",
                "public_latitude", "public_longitude", "distance_km", "qualification", "bio",
                "experience_years", "consultation_fee", "practice__name", "practice__address", "center_name", "center_address")[:50]])
        angle = (Sin(Radians(Value(lat)))*Sin(Radians(F("latitude"))) +
                 Cos(Radians(Value(lat)))*Cos(Radians(F("latitude")))*Cos(Radians(F("longitude")-lon)))
        rows = rows.annotate(distance_km=6371.0*ACos(Least(1.0, Greatest(-1.0, angle))))
        if request.query_params.get("kind") == "centers":
            centers = rows.filter(account__role="medical_center", account__centerprofile__isnull=False).annotate(
                name=F("account__centerprofile__name"), address=F("account__centerprofile__address"),
            )
            return Response(list(centers.order_by("distance_km", "account_id").values(
                "account_id", "name", "address", "latitude", "longitude", "distance_km")[:50]))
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


SPECIALTIES_FIRST_PAGE = "hader:catalog:specialties:first:v1"


def invalidate_specialties():
    try:
        cache.delete(SPECIALTIES_FIRST_PAGE)
    except RedisError:
        # The existing entry expires quickly even when invalidation is unavailable.
        pass


def first_specialty_page(request, pages, rows):
    try:
        cached = cache.get(SPECIALTIES_FIRST_PAGE)
    except RedisError:
        cached = None
    if cached is None:
        results = pages.paginate_queryset(rows, request)
        link = pages.get_next_link()
        cached = (urlsplit(link).query if link else "", results)
        try:
            cache.set(SPECIALTIES_FIRST_PAGE, cached, timeout=15)
        except RedisError:
            pass
    query, results = cached
    link = request.build_absolute_uri(request.path + "?" + query) if query else None
    return Response({"next": link, "previous": None, "results": results})


class Catalog(APIView):
    """Paginated approved providers and centers using public professional fields."""
    def get(self, request, kind):
        from .models import Clinic, Specialty, CenterProfile
        from rest_framework.pagination import CursorPagination
        class CatalogPages(CursorPagination):
            page_size = 50
            ordering = "pk"
        query = request.query_params.get("q", "")[:150]
        pages = CatalogPages()
        if kind == "specialties":
            rows = Specialty.objects.filter(is_active=True, name_ar__icontains=query)
            fields = ("id","name_ar","name_en")
            pages.ordering = "id"
            if not request.query_params:
                return first_specialty_page(request, pages, rows.values(*fields))
        elif kind == "centers":
            rows = CenterProfile.objects.filter(available("account__"), name__icontains=query)
            rows = rows.annotate(latitude=F("account__providerlocation__latitude"), longitude=F("account__providerlocation__longitude"))
            fields = ("account_id","name","city","address","maps_url","image_url","latitude","longitude")
            pages.ordering = "account_id"
        elif kind == "doctors":
            rows = Clinic.objects.filter(
                available("doctor__"), doctor__role__in=("doctor", "center_doctor"),
            ).filter(
                Q(doctor__full_name__icontains=query) | Q(specialty__name_ar__icontains=query) |
                Q(specialty_name__icontains=query))
            rows = rows.filter(Q(center__isnull=True) | available("center__"))
            if center := request.query_params.get("center"):
                rows = rows.filter(center_id=serializers.UUIDField().run_validation(center))
            rows = rows.annotate(
                center_name=Coalesce("center__centerprofile__name", "center__full_name"),
                center_address=F("center__centerprofile__address"),
                latitude=Case(When(center__isnull=True, then=F("doctor__providerlocation__latitude")),
                              default=F("center__providerlocation__latitude"), output_field=FloatField()),
                longitude=Case(When(center__isnull=True, then=F("doctor__providerlocation__longitude")),
                               default=F("center__providerlocation__longitude"), output_field=FloatField()),
            )
            fields = ("doctor_id","doctor__full_name","center_id","specialty__name_ar","specialty_name",
                      "practice__name","practice__address","practice__maps_url","practice__phone","qualification","photo_url",
                      "bio","experience_years","consultation_fee","latitude","longitude","center_name","center_address")
            pages.ordering = "doctor_id"
        else:
            from rest_framework.exceptions import NotFound
            raise NotFound()
        return pages.get_paginated_response(pages.paginate_queryset(rows.values(*fields),request))


class RepresentativeStatus(APIView):
    @transaction.atomic
    def put(self, request, pk):
        require(request,"admin")
        profile = one(RepresentativeProfile.objects.select_for_update(), account_id=pk)
        status = serializers.ChoiceField(choices=["pending","approved","rejected","suspended"]).run_validation(
            request.data.get("status"))
        if profile.status == "pending_email" and not settings.HADER_MOBILE_ADMIN_ONLY:
            return Response({"detail": "Email verification required."}, status=409)
        if settings.HADER_MOBILE_ADMIN_ONLY and status == "approved" and not profile.account.has_usable_password():
            return Response(status=409)
        account = Account.objects.select_for_update().get(pk=pk)
        if status == "approved" and not can_activate(account):
            return Response(status=409)
        account.set_portal_access(status == "approved" and account.has_usable_password())
        profile.status = status
        profile.save(update_fields=["status"])
        return Response(status=204)


class RepresentativeRenewalForm(serializers.Serializer):
    expected_ends = serializers.DateField(allow_null=True)


class RepresentativeRenewal(APIView):
    @transaction.atomic
    def post(self, request, pk):
        require(request, "admin")
        expected_ends = read(RepresentativeRenewalForm, request)["expected_ends"]
        profile = one(RepresentativeProfile.objects.select_for_update(), account_id=pk)
        account = one(Account.objects.select_for_update(), pk=profile.pk, role="representative")
        if profile.status != "approved" or not account.is_active:
            return Response(status=409)
        previous = Membership.objects.select_for_update().filter(pk=account.pk).first()
        if expected_ends != (previous.ends if previous else None):
            return Response(status=409)
        today = timezone.localdate()
        current = previous and previous.ends >= today
        starts = previous.starts if current else today
        ends = (previous.ends if current else today) + timedelta(days=30)
        Membership.objects.update_or_create(account=account, defaults={"starts": starts, "ends": ends})
        return Response(status=204)


class RepresentativeDirectory(APIView):
    def get(self, request):
        from rest_framework.pagination import CursorPagination
        require(request, "admin")
        class DirectoryPages(CursorPagination):
            page_size = 50
            ordering = "-account_id"
        rows = RepresentativeProfile.objects.annotate(
            profile_id=F("account_id"), full_name=F("account__full_name"),
            governorate=F("account__governorate"), phone=F("account__contact__phone"),
            created_at=F("account__date_joined"),
            subscription_started_at=F("account__membership__starts"),
            subscription_expires_at=F("account__membership__ends")).values(
                "account_id", "profile_id", "full_name", "governorate", "phone",
                "created_at", "status", "employer_type", "employer_name",
                "subscription_started_at", "subscription_expires_at")
        query = request.query_params.get("q", "").strip()[:150]
        if query:
            phone = "+964" + query[1:] if query.startswith("07") and query.isdigit() else query
            rows = rows.filter(
                Q(account__full_name__icontains=query) | Q(employer_name__icontains=query)
                | Q(governorate__icontains=query) | Q(phone__icontains=phone) | Q(phone__icontains=query)
            )
        pages = DirectoryPages()
        page = pages.paginate_queryset(rows, request)
        if settings.HADER_MOBILE_ADMIN_ONLY:
            for row in page:
                if row["status"] == "pending_email":
                    row["status"] = "pending"
        return pages.get_paginated_response(page)
