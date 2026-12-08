"""Shared image validation for doctor and medical-center portraits and archival imports."""

from io import BytesIO
from PIL import Image, UnidentifiedImageError
from rest_framework import serializers
from .medical_files import scan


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
        except (
            ValueError,
            OSError,
            SyntaxError,
            UnidentifiedImageError,
            Image.DecompressionBombError,
        ):
            raise serializers.ValidationError("Invalid image.")
        return mime, raw
