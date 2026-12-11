"""Administrative review, without authority to release retention holds."""
from datetime import timedelta

from django import forms
from django.core.paginator import Paginator
from django.db import transaction
from django.db.models import F
from django.http import HttpResponseForbidden
from django.shortcuts import get_object_or_404, redirect
from django.utils import timezone
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_http_methods

from .admin_accounts_portal import admin_template
from .models import (
    Account, CredentialReview, ErasureReceipt, Incident, PrivacyFollowup, VerifiedErasure,
)

from .provider_credentials import PROVIDERS, can_activate, reviewed_accounts


class CredentialForm(forms.ModelForm):
    class Meta:
        model = CredentialReview
        fields = ("authority", "reference", "expires", "verified")
        labels = {"authority": "جهة الترخيص أو التفويض", "reference": "رقم الترخيص أو مرجع الإثبات",
                  "expires": "تاريخ انتهاء الصلاحية", "verified": "تحققت مباشرة من الجهة وصحة النطاق"}
        widgets = {"expires": forms.DateInput(attrs={"type": "date"})}

    def clean(self):
        data = super().clean()
        if data.get("verified") and data.get("expires") and data["expires"] < timezone.localdate():
            self.add_error("expires", "لا يمكن اعتماد ترخيص منتهي.")
        return data


class IncidentForm(forms.ModelForm):
    class Meta:
        model = Incident
        fields = ("category", "reference")
        labels = {"category": "نوع الحادث", "reference": "مرجع البلاغ الداخلي دون بيانات شخصية"}


class DecisionForm(forms.Form):
    action = forms.ChoiceField(choices=[(k, k) for k in ("queue", "notify", "close")])
    number = forms.IntegerField(min_value=1, max_value=2**63-1)
    confirm = forms.BooleanField()


@transaction.atomic
def record_decision(user, data):
    number, action = data["number"], data["action"]
    now = timezone.now()
    if action == "close":
        return Incident.objects.filter(pk=number, closed_at=None).update(closed_by=user, closed_at=now)
    rows = PrivacyFollowup.objects.filter(pk=number)
    if action == "notify":
        if not ErasureReceipt.objects.filter(pk=number, completed_at__isnull=False).exists():
            return False
        return rows.filter(notified_at=None).update(notified_at=now, operator=user)
    if not VerifiedErasure.objects.filter(ticket_id=number).exists():
        return False
    return rows.filter(queued_at=None).update(queued_at=now, operator=user)


def submit(request, provider, credential, incident):
    if provider:
        if not credential.is_valid():
            return False
        with transaction.atomic():
            account = Account.objects.select_for_update().get(pk=provider.pk)
            credential.instance.provider = account
            credential.instance.reviewer = request.user
            credential.save()
            if not can_activate(account):
                account.set_portal_access(False)
        return True
    if request.POST.get("action") == "incident":
        if not incident.is_valid():
            return False
        incident.instance.opened_by = request.user
        incident.save()
        return True
    decision = DecisionForm(request.POST)
    return decision.is_valid() and record_decision(request.user, decision.cleaned_data)


@never_cache
@csrf_protect
@require_http_methods(["GET", "POST"])
def console(request):
    if not request.user.is_authenticated or request.user.role != "admin" or not request.user.is_active:
        return HttpResponseForbidden()
    provider = None
    if "provider" in request.GET:
        field = forms.UUIDField()
        try:
            pk = field.clean(request.GET["provider"])
        except forms.ValidationError:
            return HttpResponseForbidden()
        provider = get_object_or_404(Account, pk=pk, role__in=PROVIDERS)
    credential = CredentialForm(request.POST or None) if provider else None
    incident = IncidentForm(request.POST if request.POST.get("action") == "incident" else None)
    status = 200
    if request.method == "POST":
        if submit(request, provider, credential, incident):
            return redirect("portal-compliance") if not provider else redirect(
                f"/portal/admin/compliance?provider={provider.pk}"
            )
        status = 400
    cases = PrivacyFollowup.objects.filter(notified_at=None).order_by("pk")
    page = Paginator(cases, 25).get_page(request.GET.get("page"))
    receipts = ErasureReceipt.objects.in_bulk([case.pk for case in page])
    for case in page:
        case.result = receipts.get(case.pk)
    today = timezone.localdate()
    expiring = reviewed_accounts().filter(
        is_active=True, credential_verified=True,
        credential_expires__range=(today, today + timedelta(days=30)),
    ).annotate(expires=F("credential_expires")).order_by("expires", "pk")
    return admin_template(
        request, "compliance.html", status=status, provider=provider, credential=credential,
        incident=incident, cases=page, incidents=Incident.objects.filter(closed_at=None).order_by("pk")[:50],
        failed=status == 400, today=today, expiring=expiring[:50],
    )
