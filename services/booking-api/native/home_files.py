from botocore.exceptions import BotoCoreError, ClientError
from django.conf import settings
from django.db import transaction
from django.http import FileResponse
from rest_framework.exceptions import ValidationError
from rest_framework.parsers import MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView
from .care import one, require
from .models import HomeDocument, HomeRequest
from .medical_files import validate_upload
from .views import RecordStorageUnavailable, storage


class HomeFiles(APIView):
    parser_classes = [MultiPartParser]

    def visit(self, request, pk, lock=False):
        require(request, "patient", "home_service_provider")
        rows = HomeRequest.objects.select_for_update() if lock else HomeRequest.objects
        scope = (
            {"patient": request.user}
            if request.user.role == "patient"
            else {"provider_id": request.user.pk}
        )
        return one(rows, pk=pk, **scope)

    def get(self, request, pk, document=None):
        visit = self.visit(request, pk)
        files = HomeDocument.objects.filter(request=visit)
        if request.user.role == "patient" and visit.status != "results_ready":
            files = files.exclude(kind="result")
        if document is None:
            return Response(
                list(files.order_by("id").values("id", "kind", "name", "mime", "size")[:100])
            )
        row = one(files, pk=document)
        try:
            obj = storage().get_object(
                Bucket=settings.S3_BUCKET,
                Key=f"{visit.patient_id}/{row.pk}",
                **settings.S3_OWNER_PARAMETERS,
            )
        except (BotoCoreError, ClientError) as exc:
            raise RecordStorageUnavailable() from exc
        response = FileResponse(
            obj["Body"],
            as_attachment=True,
            filename=row.name,
            content_type="application/octet-stream",
        )
        response["Content-Length"] = obj["ContentLength"]
        response["Cache-Control"] = "private, no-store"
        response["X-Content-Type-Options"] = "nosniff"
        return response

    @staticmethod
    def can_upload(visit, role):
        statuses = ("pending", "quoted", "confirmed") if role == "patient" else ("completed",)
        return visit.provider.kind == "lab" and visit.status in statuses

    @transaction.atomic
    def post(self, request, pk):
        visit = self.visit(request, pk, lock=True)
        kind = "prescription" if request.user.role == "patient" else "result"
        if not self.can_upload(visit, request.user.role):
            return Response(status=409)
        file = request.FILES.get("file")
        if not file:
            raise ValidationError("Select a PDF, PNG or JPEG up to 10 MiB.")
        if HomeDocument.objects.filter(request=visit).count() >= 100:
            raise ValidationError("Too many documents.")
        row = HomeDocument(
            request=visit,
            kind=kind,
            name=file.name,
            size=file.size,
            mime=validate_upload(file, ("JPEG", "PNG")),
        )
        try:
            storage().upload_fileobj(
                file,
                settings.S3_BUCKET,
                f"{visit.patient_id}/{row.pk}",
                **(
                    {"ExtraArgs": settings.S3_OWNER_PARAMETERS}
                    if settings.S3_OWNER_PARAMETERS
                    else {}
                ),
            )
        except (BotoCoreError, ClientError) as exc:
            raise RecordStorageUnavailable() from exc
        row.save(force_insert=True)
        return Response({"id": row.pk}, 201)
