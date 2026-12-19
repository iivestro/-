from pathlib import Path
from uuid import uuid4

from django import forms
from django.conf import settings
from django.contrib.auth import authenticate, logout
from django.core.paginator import Paginator
from django.db import transaction
from django.db.models import Q
from django.http import FileResponse, Http404, HttpResponse, HttpResponseForbidden
from django.shortcuts import get_object_or_404, redirect, render
from django.urls import reverse
from django.utils.cache import patch_vary_headers
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_http_methods, require_safe
from rest_framework.throttling import SimpleRateThrottle

from .admin_mfa import complete_login
from .chat_images import Upload
from .directory import available
from .limits import SharedWindow
from .models import CenterPortrait, Clinic, DoctorPortrait


CLINICS = Clinic.objects.filter(center__isnull=True, doctor__role="doctor")
ASSET_DIRECTORY = Path(__file__).with_name("portal_assets")
ASSETS = {
    "admin-doctor-photos-1.css": (ASSET_DIRECTORY / "admin-doctor-photos-1.css", "text/css"),
    "admin-dashboard.css": (ASSET_DIRECTORY / "admin-dashboard.css", "text/css"),
    "hader-logo.webp": (ASSET_DIRECTORY / "hader-logo.webp", "image/webp"),
}


class AdminLoginThrottle(SharedWindow, SimpleRateThrottle):
    rate = "12/min"
    scope = "admin-portrait-login"

    def get_cache_key(self, request, view):
        return self.cache_format % {"scope": self.scope, "ident": self.get_ident(request)}


class LoginForm(forms.Form):
    email = forms.EmailField(max_length=150)
    password = forms.CharField(max_length=128, strip=False)


class DoctorSelection(forms.Form):
    doctor = forms.UUIDField()


@require_safe
def asset(request, name):
    asset_file = ASSETS.get(name)
    if asset_file is None:
        raise Http404
    path, content_type = asset_file
    response = FileResponse(path.open("rb"), content_type=content_type)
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


def page(request, *, error="", status=200):
    admin = request.user.is_authenticated and request.user.role == "admin"
    context = {"admin": admin, "admin_shell": admin and settings.HADER_MOBILE_ADMIN_ONLY, "error": error, "admin_mfa": settings.HADER_ADMIN_MFA_REQUIRED}
    if admin:
        query = request.GET.get("q", "").strip()[:150]
        directory = CLINICS.select_related("doctor").order_by("doctor__full_name", "pk")
        context.update(query=query, doctors=Paginator(directory.filter(
            doctor__full_name__icontains=query), 50).get_page(request.GET.get("page")))
        selection = DoctorSelection(request.GET)
        if request.GET.get("doctor") and selection.is_valid():
            clinic = get_object_or_404(directory, pk=selection.cleaned_data["doctor"])
            context.update(clinic=clinic, has_portrait=DoctorPortrait.objects.filter(pk=clinic.pk).exists())
    response = render(request, "doctor_portraits.html", context, status=status)
    response["Content-Security-Policy"] = (
        "default-src 'none'; script-src 'none'; img-src 'self'; style-src 'self'; "
        "form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
    )
    response["X-Frame-Options"] = "DENY"
    response["Referrer-Policy"] = "same-origin"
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
    if request.method == "GET":
        return page(request)
    action = request.POST.get("action")
    if action == "login":
        if not AdminLoginThrottle().allow_request(request, None):
            return page(request, error="محاولات دخول كثيرة. حاول مجدداً بعد دقيقة.", status=429)
        credentials = LoginForm(request.POST)
        if credentials.is_valid():
            account = authenticate(request, username=credentials.cleaned_data["email"],
                                   password=credentials.cleaned_data["password"])
            if account is not None and account.role == "admin" and complete_login(request, account, request.POST.get("otp")):
                return redirect("doctor-portrait-admin")
        return page(request, error="تعذر تسجيل الدخول بحساب مدير.", status=403)
    if action == "logout":
        logout(request)
        return redirect("doctor-portrait-admin")
    if not request.user.is_authenticated or request.user.role != "admin":
        return page(request, error="هذه العملية تتطلب صلاحية الإدارة.", status=403)
    selection = DoctorSelection(request.GET)
    if action not in {"save", "delete"} or not selection.is_valid():
        return page(request, error="اختر الطبيب والعملية أولاً.", status=400)
    with transaction.atomic():
        clinic = get_object_or_404(CLINICS.select_for_update(), pk=selection.cleaned_data["doctor"])
        error = update_portrait(request, clinic, action)
    if error:
        return page(request, error=error, status=400)
    return redirect(f"{reverse('doctor-portrait-admin')}?doctor={clinic.pk}")
