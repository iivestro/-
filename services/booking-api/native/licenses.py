"""Private professional evidence, separate from public portraits and patient records."""

from datetime import timedelta
from django import forms
from django.conf import settings
from django.core.paginator import Paginator
from django.db import transaction
from django.db.models import F, Q
from django.http import HttpResponse, HttpResponseForbidden
from django.shortcuts import get_object_or_404, redirect
from django.urls import reverse
from django.utils import timezone
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_GET, require_http_methods
from rest_framework.exceptions import ValidationError
from .admin_accounts_portal import admin_template
from .medical_files import MedicalScannerUnavailable, validate_upload
from .models import Account, CredentialReview, LicenseFile
from .provider_credentials import PROVIDERS, reviewed_accounts, can_activate

GROUPS = {
    "doctor": "الأطباء المستقلون",
    "center_doctor": "أطباء المراكز",
    "talk_doctor": "أطباء تحدث مع طبيب",
    "medical_center": "المراكز الطبية",
    "lab": "المختبرات",
    "nursing": "الممرضون والممرضات",
    "representative": "المندوبون",
}
FILES = {
    "identity": "الهوية المهنية",
    "degree": "الشهادة العلمية",
    "practice": "إجازة ممارسة المهنة",
    "facility": "ترخيص المنشأة",
}


class Evidence(forms.Form):
    kind = forms.ChoiceField(choices=FILES.items(), label="نوع الوثيقة")
    file = forms.FileField(label="صورة أو ملف بصيغة بي دي إف حتى ١٠ ميغابايت")


class Review(forms.ModelForm):
    decision = forms.ChoiceField(
        label="قرار المراجعة",
        choices=[("", "اختر القرار"), ("approve", "اعتماد"), ("reject", "رفض")],
    )
    confirm = forms.BooleanField(label="راجعت الوثائق وتحققت من جهة الإصدار")

    class Meta:
        model = CredentialReview
        fields = ("authority", "reference", "expires")
        labels = {
            "authority": "الجهة المانحة",
            "reference": "رقم الترخيص",
            "expires": "انتهاء الترخيص",
        }
        widgets = {"expires": forms.DateInput(attrs={"type": "date"})}


def authorized(user):
    return (
        user.is_authenticated
        and user.is_active
        and user.role == "admin"
        and settings.HADER_ADMIN_MFA_REQUIRED
    )


@never_cache
@require_GET
def download(request, pk):
    if not authorized(request.user):
        return HttpResponseForbidden()
    item = get_object_or_404(LicenseFile, pk=pk)
    response = HttpResponse(bytes(item.content), content_type=item.mime)
    response["Content-Disposition"] = 'attachment; filename="license-%s.%s"' % (
        pk,
        item.mime.split("/")[-1],
    )
    response["X-Content-Type-Options"] = "nosniff"
    response["Content-Security-Policy"] = "default-src 'none'; sandbox"
    return response


def store(provider, user, form):
    if not form.is_valid():
        return False
    file = form.cleaned_data["file"]
    try:
        if not settings.MEDICAL_CLAMAV_HOST:
            raise MedicalScannerUnavailable()
        mime = validate_upload(file)
    except (ValidationError, MedicalScannerUnavailable):
        form.add_error("file", "رُفض الملف أو تعذّر فحصه. لم يُحفظ أي ملف.")
        return False
    LicenseFile.objects.create(
        provider=provider,
        uploader=user,
        kind=form.cleaned_data["kind"],
        mime=mime,
        content=file.read(),
    )
    return True


@transaction.atomic
def decide(provider, user, form):
    if not form.is_valid():
        return False
    account = Account.objects.select_for_update().get(pk=provider.pk)
    item = form.save(commit=False)
    item.provider = account
    item.reviewer = user
    item.verified = form.cleaned_data["decision"] == "approve"
    required = {"identity", "degree", "practice"}
    if account.role == "medical_center":
        required = {"facility"}
    elif account.role == "home_service_provider" and account.homeprovider.kind == "lab":
        required.add("facility")
    elif account.role == "representative":
        required = {"identity"}
    kinds = set(
        LicenseFile.objects.filter(provider=provider).values_list("kind", flat=True)
    )
    if item.verified and (
        item.expires < timezone.localdate() or not required.issubset(kinds)
    ):
        form.add_error(
            None,
            "تحقق من الصلاحية واستكمل الوثائق المطلوبة. "
            + "، ".join(FILES[k] for k in sorted(required - kinds)),
        )
        return False
    item.save()
    if not can_activate(account) or (
        account.role == "talk_doctor" and not item.verified
    ):
        account.set_portal_access(False)
    return True


@never_cache
@csrf_protect
@require_http_methods(["GET", "POST"])
def console(request):
    if not authorized(request.user):
        return HttpResponseForbidden()
    today = timezone.localdate()
    soon = today + timedelta(days=30)
    if "provider" in request.GET:
        try:
            pk = forms.UUIDField().clean(request.GET["provider"])
        except forms.ValidationError:
            return HttpResponseForbidden()
        provider = get_object_or_404(Account, pk=pk, role__in=PROVIDERS)
        action = request.POST.get("action")
        if action == "review":
            request.admin_activity = "مراجعة الترخيص"
        elif action == "upload":
            request.admin_activity = "رفع وثيقة"
        upload = Evidence(request.POST if action == "upload" else None, request.FILES)
        review = Review(request.POST if action == "review" else None)
        if (action == "upload" and store(provider, request.user, upload)) or (
            action == "review" and decide(provider, request.user, review)
        ):
            return redirect(reverse("licenses", query={"provider": provider.pk}))
        files = (
            LicenseFile.objects.filter(provider=provider)
            .defer("content")
            .order_by("-pk")
        )
        return admin_template(
            request,
            "licenses.html",
            status=400 if request.method == "POST" else 200,
            provider=provider,
            upload=upload,
            review=review,
            documents=[(FILES[f.kind], f) for f in files],
            today=today,
            soon=soon,
        )
    if request.method != "GET":
        return HttpResponseForbidden()
    rows = reviewed_accounts().annotate(
        expiry=F("credential_expires"), verified=F("credential_verified")
    )
    kind = request.GET.get("kind", "")
    query = request.GET.get("q", "").strip()[:150]
    if kind in ("lab", "nursing"):
        rows = rows.filter(
            homeprovider__kind__in=["lab"]
            if kind == "lab"
            else ["nurse_male", "nurse_female"]
        )
    elif kind in GROUPS:
        rows = rows.filter(role=kind)
    if query:
        rows = rows.filter(
            Q(full_name__icontains=query) | Q(centerprofile__name__icontains=query)
        )
    page = Paginator(
        rows.select_related("centerprofile").order_by("expiry", "full_name", "pk"), 40
    ).get_page(request.GET.get("page"))
    return admin_template(
        request,
        "licenses.html",
        groups=GROUPS.items(),
        page=page,
        kind=kind,
        query=query,
        today=today,
        soon=soon,
    )
