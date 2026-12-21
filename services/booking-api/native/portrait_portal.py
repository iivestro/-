from pathlib import Path
from uuid import uuid4

from django.db.models import Q
from django.http import FileResponse, Http404, HttpResponse, HttpResponseForbidden
from django.shortcuts import get_object_or_404, redirect
from django.urls import reverse
from django.utils.cache import patch_vary_headers
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_http_methods, require_safe
from rest_framework.throttling import SimpleRateThrottle

from .chat_images import Upload
from .directory import available
from .limits import SharedWindow
from .models import CenterPortrait, DoctorPortrait


ASSET_DIRECTORY = Path(__file__).with_name("portal_assets")
ASSETS = {
    "admin-doctor-photos-1.css": (ASSET_DIRECTORY / "admin-doctor-photos-1.css", "text/css"),
    "admin-dashboard.css": (ASSET_DIRECTORY / "admin-dashboard.css", "text/css"),
    **{name: (ASSET_DIRECTORY / name, content_type) for name, content_type in (
        ("location-map.css", "text/css"), ("location-picker.js", "text/javascript"),
        ("maplibre-gl.css", "text/css"), ("maplibre-gl.mjs", "text/javascript"),
        ("maplibre-gl-worker.mjs", "text/javascript"), ("maplibre-gl-shared.mjs", "text/javascript"),
        ("maplibre-license.txt", "text/plain"),
    )},
    "hader-logo.webp": (ASSET_DIRECTORY / "hader-logo.webp", "image/webp"),
}


class AdminLoginThrottle(SharedWindow, SimpleRateThrottle):
    rate = "12/min"
    scope = "admin-portrait-login"

    def get_cache_key(self, request, view):
        return self.cache_format % {"scope": self.scope, "ident": self.get_ident(request)}


@require_safe
def asset(request, name):
    asset_file = ASSETS.get(name)
    if asset_file is None:
        raise Http404
    path, content_type = asset_file
    if not path.is_file():
        raise Http404
    response = FileResponse(path.open("rb"), content_type=content_type)
    if name == "maplibre-gl-worker.mjs":
        # Allow only the worker module to load its shared code and public map data.
        response["Content-Security-Policy"] = (
            "default-src 'none'; script-src 'self'; connect-src 'self' https://tiles.openfreemap.org; "
            "img-src 'self' data: blob: https://tiles.openfreemap.org; "
            "base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
        )
    patch_vary_headers(response, ("Cookie", "Authorization"))
    if request.COOKIES or request.headers.get("Authorization"):
        response["Cache-Control"] = "private, no-store"
    else:
        response["Cache-Control"] = "public, max-age=300, s-maxage=3600"
    return response


@never_cache
@require_safe
def portrait(request, pk):
    if not request.user.is_authenticated:
        return HttpResponseForbidden()
    photos = DoctorPortrait.objects.filter(clinic__doctor__role__in=("doctor", "center_doctor"))
    if request.user.role != "admin":
        photos = photos.filter(available("clinic__doctor__")).filter(
            Q(clinic__center__isnull=True) | available("clinic__center__"))
    photo = get_object_or_404(photos, pk=pk)
    return HttpResponse(bytes(photo.content), content_type=photo.mime)


@never_cache
@require_safe
def center_portrait(request, pk):
    if not request.user.is_authenticated:
        return HttpResponseForbidden()
    photos = CenterPortrait.objects.filter(center__account__role="medical_center")
    if request.user.role != "admin":
        photos = photos.filter(available("center__account__"))
    photo = get_object_or_404(photos, pk=pk)
    response = HttpResponse(bytes(photo.content), content_type=photo.mime)
    response["X-Content-Type-Options"] = "nosniff"
    return response


def update_portrait(request, clinic, action):
    if action == "save":
        upload = Upload(data=request.FILES)
        if not upload.is_valid():
            return "اختر صورة JPG أو PNG أو WebP صالحة لا تتجاوز 5 ميغابايت."
        mime, content = upload.validated_data["image"]
        DoctorPortrait.objects.update_or_create(clinic=clinic, defaults={"mime": mime, "content": content})
        clinic.photo_url = reverse("doctor-portrait", args=[clinic.pk]) + f"?v={uuid4().hex}"
    else:
        DoctorPortrait.objects.filter(clinic=clinic).delete()
        clinic.photo_url = ""
    clinic.save(update_fields=["photo_url"])
    return ""


@never_cache
@csrf_protect
@require_http_methods(["GET", "POST"])
def doctor_portraits(request):
    if request.method != "GET":
        return HttpResponseForbidden()
    if not request.user.is_authenticated:
        return redirect("portal-start")
    if request.user.role != "admin":
        return HttpResponseForbidden()
    return redirect(reverse("portal-accounts", query={"role": "doctor"}))
