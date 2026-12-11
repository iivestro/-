"""Metadata-only legal case tracking. Evidence is held in the restricted external register."""
from django import forms
from django.core.paginator import Paginator
from django.db import transaction
from django.http import HttpResponseForbidden
from django.shortcuts import get_object_or_404, redirect
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_http_methods

from .admin_accounts_portal import admin_template
from .models import GovernanceCase, GovernanceEvent


REVIEW_PERMISSION = "native.review_governancecase"


class IntakeForm(forms.Form):
    kind = forms.ChoiceField(label="نوع المعاملة", choices=GovernanceCase.Kind.choices)


class TransitionForm(forms.Form):
    case = forms.UUIDField()
    state = forms.ChoiceField(choices=[
        (GovernanceCase.State.REVIEW, "قيد المراجعة"), (GovernanceCase.State.CLOSED, "مغلق"),
    ])


@transaction.atomic
def update_case(user, data):
    action = data.get("action")
    if action == "open":
        form = IntakeForm(data)
        if not form.is_valid():
            return 400
        case = GovernanceCase.objects.create(kind=form.cleaned_data["kind"])
    elif action == "transition":
        if not user.has_perm(REVIEW_PERMISSION):
            return 403
        form = TransitionForm(data)
        if not form.is_valid():
            return 400
        case = get_object_or_404(GovernanceCase.objects.select_for_update(), pk=form.cleaned_data["case"])
        state = form.cleaned_data["state"]
        allowed = {
            GovernanceCase.State.OPEN: GovernanceCase.State.REVIEW,
            GovernanceCase.State.REVIEW: GovernanceCase.State.CLOSED,
        }
        if allowed.get(case.state) != state:
            return 409
        case.state = state
        case.save(update_fields=["state"])
    else:
        return 400
    GovernanceEvent.objects.create(case=case, actor=user.pk, state=case.state)
    return 200


@never_cache
@csrf_protect
@require_http_methods(["GET", "POST"])
def cases(request):
    user = request.user
    if not user.is_authenticated or not user.is_active or user.role != "admin":
        return HttpResponseForbidden()
    status = 200
    if request.method == "POST":
        status = update_case(user, request.POST)
        if status == 403:
            return HttpResponseForbidden()
        if status == 200:
            return redirect("portal-governance-cases")
    rows = GovernanceCase.objects.order_by("-opened_at", "pk")
    page = Paginator(rows, 30).get_page(request.GET.get("page"))
    return admin_template(request, "governance_cases.html", status=status, page=page,
                          intake=IntakeForm(), reviewer=user.has_perm(REVIEW_PERMISSION), response_failed=status != 200)
