"""Emergency availability, chat ownership, messages, and closure."""
from django.db import transaction
from django.db.models import Q
from django.utils.timezone import localdate
from rest_framework.exceptions import APIException, NotFound
from rest_framework.response import Response
from rest_framework.views import APIView
from .care_common import TextForm, listing, one, read, require
from .models import Account, ChatMessage, EmergencyChat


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
