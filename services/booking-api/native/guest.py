import hashlib
import secrets
from django.db import transaction
from rest_framework import serializers
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView
from .care import Messages, one, read, TextForm
from .chat_images import Images
from .models import ChatMessage, EmergencyChat
from rest_framework.exceptions import NotFound


class GuestData(serializers.Serializer):
    full_name = serializers.CharField(max_length=150, min_length=2)


class Guests(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        name = read(GuestData, request)["full_name"]
        token = secrets.token_urlsafe(32)
        chat = EmergencyChat.objects.create(visitor_name=name, visitor_digest=digest(token))
        return Response({"chat_id": chat.pk, "token": token}, 201)


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


class GuestScope:
    authentication_classes = []
    permission_classes = [AllowAny]

    def scoped(self, request, pk, lock=False):
        token = request.headers.get("X-Chat-Token", "")
        if len(token) not in (43, 72):
            raise NotFound()
        rows = EmergencyChat.objects.select_for_update() if lock else EmergencyChat.objects
        return one(rows, pk=pk, patient__isnull=True, visitor_digest=digest(token))


class GuestMessages(GuestScope, Messages):
    @transaction.atomic
    def post(self, request, pk):
        row = self.scoped(request, pk, lock=True)
        message = ChatMessage.objects.create(chat=row, **read(TextForm, request))
        return Response({"id": message.pk}, 201)


class GuestImages(GuestScope, Images):
    pass

class ResumeGuest(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request, legacy_id):
        token = request.headers.get("X-Chat-Token", "")
        if len(token) != 72:
            raise NotFound()
        chat = one(EmergencyChat.objects, legacy_id=legacy_id, visitor_digest=digest(token), patient__isnull=True)
        return Response({"chat_id":chat.pk})
