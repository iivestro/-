from io import BytesIO
from PIL import Image, UnidentifiedImageError
from django.http import HttpResponse
from rest_framework import serializers
from rest_framework.parsers import MultiPartParser
from .care import Messages, one
from .models import ChatImage, ChatMessage
from .medical_files import scan
from django.db import transaction
from rest_framework.response import Response


class Upload(serializers.Serializer):
    image = serializers.FileField()
    body = serializers.CharField(max_length=2000, required=False, allow_blank=True)

    def validate_image(self, value):
        if value.size > 5 * 1024 * 1024:
            raise serializers.ValidationError("Maximum size is 5 MiB.")
        raw = value.read()
        scan(raw)
        try:
            with Image.open(BytesIO(raw), formats=["JPEG", "PNG", "WEBP"]) as image:
                if image.width * image.height > 24000000 or getattr(image, "n_frames", 1) != 1:
                    raise ValueError
                mime = Image.MIME[image.format]
                image.verify()
            with Image.open(BytesIO(raw)) as image:
                image.load()
        except (ValueError, OSError, SyntaxError, UnidentifiedImageError, Image.DecompressionBombError):
            raise serializers.ValidationError("Invalid image.")
        return mime, raw


class Images(Messages):
    parser_classes = [MultiPartParser]

    @transaction.atomic
    def post(self, request, pk):
        chat = self.scoped(request, pk, lock=True)
        form = Upload(data=request.data)
        form.is_valid(raise_exception=True)
        msg = ChatMessage.objects.create(chat=chat, author=request.user if request.user.is_authenticated else None, body=form.validated_data.get("body", ""))
        mime, content = form.validated_data["image"]
        ChatImage.objects.create(message=msg, mime=mime, content=content)
        return Response({"id": msg.pk, "attachment_mime": mime}, 201)

    def get(self, request, pk, message):
        chat = self.scoped(request, pk)
        image = one(ChatImage.objects, message_id=message, message__chat=chat)
        response = HttpResponse(bytes(image.content), content_type=image.mime)
        response["Cache-Control"] = "private, no-store"
        response["X-Content-Type-Options"] = "nosniff"
        return response
