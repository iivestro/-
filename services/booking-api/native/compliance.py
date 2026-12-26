"""Administrative review, without authority to release retention holds."""

from django import forms
from django.core.paginator import Paginator
from django.db import transaction
from django.http import HttpResponseForbidden
from django.shortcuts import redirect
from django.utils import timezone
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_http_methods

from .admin_accounts_portal import admin_template
from .portal_features import ROLE_LABELS
from .models import (
    ErasureReceipt,
    PrivacyFollowup,
    VerifiedErasure,
)


class DecisionForm(forms.Form):
    action = forms.ChoiceField(choices=[(k, k) for k in ("queue", "notify")])
    number = forms.IntegerField(min_value=1, max_value=2**63-1)
    confirm = forms.BooleanField()


@transaction.atomic
def record_decision(user, data):
    number, action = data["number"], data["action"]
    now = timezone.now()
    rows = PrivacyFollowup.objects.filter(pk=number)
    if action == "notify":
        if not ErasureReceipt.objects.filter(pk=number, completed_at__isnull=False).exists():
            return False
        return rows.filter(notified_at=None).update(notified_at=now, operator=user)
    if not VerifiedErasure.objects.filter(ticket_id=number).exists():
        return False
    return rows.filter(queued_at=None).update(queued_at=now, operator=user)


@never_cache
@csrf_protect
@require_http_methods(["GET", "POST"])
def console(request):
    if not request.user.is_authenticated or request.user.role != "admin" or not request.user.is_active:
        return HttpResponseForbidden()
    status = 200
    if request.method == "POST":
        decision = DecisionForm(request.POST)
        if decision.is_valid() and record_decision(request.user, decision.cleaned_data):
            return redirect("portal-compliance")
        status = 400
    cases = PrivacyFollowup.objects.filter(notified_at=None).order_by("pk")
    page = Paginator(cases, 25).get_page(request.GET.get("page"))
    receipts = ErasureReceipt.objects.in_bulk([case.pk for case in page])
    requesters = {row.ticket_id: row for row in VerifiedErasure.objects.filter(ticket_id__in=[case.pk for case in page]).select_related("account")}
    for case in page:
        case.result = receipts.get(case.pk)
        verified = requesters.get(case.pk)
        case.requester = verified.account.full_name if verified else ""
        case.requester_is_patient = bool(verified and verified.account.role == "patient")
        case.requester_role = ROLE_LABELS.get(verified.account.role, "بوابة المستشفى") if verified else ""
        case.requested_at = verified.verified_at if verified else None
    return admin_template(request, "compliance.html", status=status, cases=page, failed=status==400)
