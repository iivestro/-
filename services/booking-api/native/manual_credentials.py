"""Record an administrator's offline professional verification without storing documents."""
from uuid import uuid4

from django import forms
from django.db import transaction
from django.http import HttpResponseForbidden
from django.shortcuts import get_object_or_404, redirect
from django.urls import reverse
from django.utils import timezone
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_POST

from .models import Account, CredentialReview
from .provider_credentials import PROVIDERS


class OfficeApprovalForm(forms.Form):
    office_confirm = forms.BooleanField(label="تحققت من الوثائق الأصلية في المكتب")
    office_expires = forms.DateField(label="صالح لغاية", widget=forms.DateInput(attrs={"type": "date"}))

    def clean_office_expires(self):
        expiry = self.cleaned_data["office_expires"]
        if expiry < timezone.localdate():
            raise forms.ValidationError("تاريخ الصلاحية منتهٍ.")
        return expiry


def record_review(provider, actor, expiry):
    CredentialReview.objects.create(
        provider=provider, reviewer=actor, authority="اعتماد مكتبي",
        reference="office-" + uuid4().hex, expires=expiry, verified=True,
    )


@never_cache
@csrf_protect
@require_POST
@transaction.atomic
def approve(request, account_id):
    if not request.user.is_authenticated or not request.user.is_active or request.user.role != "admin":
        return HttpResponseForbidden()
    provider = get_object_or_404(Account.objects.select_for_update(), pk=account_id, role__in=PROVIDERS, archived_at__isnull=True)
    form = OfficeApprovalForm(request.POST)
    if not form.is_valid():
        request.session["portal_access_error"] = "أكد المراجعة المكتبية وأدخل تاريخ صلاحية سارياً."
    else:
        record_review(provider, request.user, form.cleaned_data["office_expires"])
        request.admin_activity = "اعتماد مكتبي"
    return redirect(reverse("portal-accounts", query={"role": provider.role}))
