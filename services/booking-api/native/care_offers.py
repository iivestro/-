"""Medical offers and patient notifications."""
from django.db import transaction
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView
from .care_common import TextForm, listing, read, require
from .idempotency import replayable_creation
from .models import Notice, Offer
from .push import enqueue_broadcast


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
        return self.create(request)

    @replayable_creation("offer")
    def create(self, request):
        row = Offer.objects.create(**read(OfferForm, request))
        enqueue_broadcast(Notice.objects.create(audience="patient", body=row.body))
        return Response({"id": row.pk}, 201)
