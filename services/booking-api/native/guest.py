import hashlib
import secrets
from django.db import transaction
from rest_framework import serializers
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView
from .care import Messages, TextForm, one, read, require_emergency_availability
from .chat_images import Images
from .models import ChatMessage, EmergencyChat
from rest_framework.exceptions import NotFound


class GuestData(serializers.Serializer):
    full_name = serializers.CharField(max_length=150, min_length=2)


class Guests(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        name = read(GuestData, request)["full_name"]
        require_emergency_availability()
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


class PublicChatContract(APIView):
    """Public landing page contract, backed by the independent chat tables."""
    authentication_classes = []
    permission_classes = [AllowAny]

    @transaction.atomic
    def post(self, request):
        action = request.data.get("action")
        if action == "create_chat":
            name = GuestData(data={"full_name":request.data.get("name")})
            name.is_valid(raise_exception=True)
            require_emergency_availability()
            token = secrets.token_urlsafe(32)
            chat = EmergencyChat.objects.create(visitor_name=name.validated_data["full_name"],visitor_digest=digest(token))
            return Response({"chat":{"id":str(chat.pk),"visitor_name":chat.visitor_name,"status":"open"},"access_token":token})
        if action not in ("visitor_send","visitor_get"):
            raise serializers.ValidationError("Unknown chat operation.")
        token = request.data.get("access_token")
        key = str(request.data.get("chat_id",""))
        if not isinstance(token,str) or len(token) not in (43,72):
            raise NotFound()
        from uuid import UUID
        if key.isascii() and key.isdigit() and len(key) <= 18:
            selector = {"pk":int(key)}
        else:
            try:
                selector = {"legacy_id":UUID(key)}
            except ValueError:
                raise NotFound()
        chat = one(EmergencyChat.objects.select_for_update(), **selector, patient__isnull=True,visitor_digest=digest(token))
        if action == "visitor_send":
            form = TextForm(data={"body":request.data.get("message")})
            form.is_valid(raise_exception=True)
            ChatMessage.objects.create(chat=chat, sender_name=chat.visitor_name,sender_type="visitor",**form.validated_data)
            return Response({"success":True})
        rows = ChatMessage.objects.filter(chat=chat).order_by("-id").values("id","body","author_id","sender_type","created_at")[:100]
        return Response({"chat":{"id":str(chat.pk),"visitor_name":chat.visitor_name,"status":"open"},
            "messages":[{"id":str(row["id"]),"message":row["body"],"created_at":row["created_at"],
                         "sender_type":row["sender_type"] or ("doctor" if row["author_id"] else "visitor")}
                        for row in reversed(list(rows))]})
