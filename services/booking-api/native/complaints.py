"""Patient-only reports, with private, scanned optional attachments."""
from django.core.paginator import Paginator
from django.http import HttpResponse, HttpResponseForbidden
from django.shortcuts import get_object_or_404
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_GET
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.parsers import MultiPartParser
from rest_framework.views import APIView

from .admin_accounts_portal import admin_template
from .care_common import listing, require
from .chat_images import Upload
from .models import Complaint
from .http import ObjectParser
from .limits import SharedUserRateThrottle


class ComplaintForm(serializers.Serializer):
    kind = serializers.ChoiceField(choices=["complaint", "problem"])
    body = serializers.CharField(max_length=2000)
    image = serializers.FileField(required=False)


class ComplaintLimit(SharedUserRateThrottle):
    scope = "complaint"
    rate = "10/hour"


class Complaints(APIView):
    parser_classes = [ObjectParser, MultiPartParser]
    throttle_classes = [*APIView.throttle_classes, ComplaintLimit]
    def get(self, request):
        require(request, "patient")
        return listing(request, Complaint.objects.filter(owner=request.user), "id", "kind", "body", "created_at")

    def post(self, request):
        require(request, "patient")
        form = ComplaintForm(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        image = data.pop("image", None)
        if image is not None:
            upload = Upload(data={"image": image})
            upload.is_valid(raise_exception=True)
            data["mime"], data["image"] = upload.validated_data["image"]
        row = Complaint.objects.create(owner=request.user, **data)
        return Response({"id": row.pk}, status=201)


def administrator(request):
    return request.user.is_authenticated and request.user.is_active and request.user.role == "admin"


@never_cache
@require_GET
def console(request):
    if not administrator(request):
        return HttpResponseForbidden()
    rows = Complaint.objects.select_related("owner").defer("image").order_by("-pk")
    page = Paginator(rows, 25).get_page(request.GET.get("page"))
    return admin_template(request, "admin_complaints.html", page=page)


@never_cache
@require_GET
def attachment(request, pk):
    if not administrator(request):
        return HttpResponseForbidden()
    row = get_object_or_404(Complaint.objects.exclude(mime=""), pk=pk)
    response = HttpResponse(bytes(row.image), content_type=row.mime)
    response["X-Content-Type-Options"] = "nosniff"
    response["Content-Security-Policy"] = "default-src 'none'; sandbox"
    return response
