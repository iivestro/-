"""Administrative controls. The console uses metadata-only queries."""

from django import forms
from django.core.paginator import Paginator
from django.db import transaction
from django.db.models import Count, Q
from django.http import HttpResponseForbidden
from django.shortcuts import get_object_or_404, redirect
from django.utils import timezone
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_http_methods

from .admin_accounts_portal import admin_template
from .doctor_chat_services import (
    audit,
    close_threads,
    control,
    deployment_allowed,
    eligible_doctors,
    policy_digest,
)
from .governance_cases import REVIEW_PERMISSION
from .models import (
    Account,
    DoctorChatAudit,
    DoctorChatConsent,
    DoctorChatHold,
    DoctorChatPolicy,
    DoctorChatProvider,
    DoctorThread,
    GovernanceCase,
)

PERMISSION = "native.manage_doctor_chat"


class ProviderForm(forms.Form):
    doctor = forms.UUIDField(label="معرّف حساب الطبيب")
    approved = forms.BooleanField(label="اعتماد الطبيب للمحادثات", required=False)


class PolicyForm(forms.Form):
    audience = forms.ChoiceField(label="الإقرار المخصص لـ", choices=DoctorChatPolicy.Audience)
    body = forms.CharField(label="النص الكامل", widget=forms.Textarea, max_length=12000)


class RetentionForm(forms.Form):
    days = forms.IntegerField(
        label="أيام الاحتفاظ بعد الإنهاء", min_value=1, max_value=36500, required=False
    )
    reference = forms.RegexField(
        label="مرجع اعتماد السياسة", regex=r"^[A-Za-z0-9._/-]+\Z", max_length=64, required=False
    )

    def clean(self):
        data = super().clean()
        if bool(data.get("days")) != bool(data.get("reference")):
            raise forms.ValidationError(
                "حدد مدة الاحتفاظ والمرجع معاً، أو اتركهما فارغين لتعطيل الإتلاف."
            )
        return data


class HoldForm(forms.Form):
    thread = forms.UUIDField(label="معرّف المحادثة")
    case = forms.UUIDField(label="معرّف المعاملة القانونية")


class SwitchForm(forms.Form):
    enabled = forms.BooleanField(label="تفعيل الخدمة", required=False)


FORMS = {
    "provider": ProviderForm,
    "policy": PolicyForm,
    "retention": RetentionForm,
    "hold": HoldForm,
    "release": HoldForm,
    "switch": SwitchForm,
}


@transaction.atomic
def save_provider(data, actor):
    account = get_object_or_404(
        Account.objects.select_for_update(), pk=data["doctor"], role__in=("doctor", "center_doctor")
    )
    approve = data["approved"]
    if approve and not eligible_doctors().filter(pk=account.pk).exists():
        return 409
    provider, _ = DoctorChatProvider.objects.get_or_create(pk=account.pk)
    provider.approved = approve
    if not approve:
        provider.available_until = None
        close_threads(DoctorThread.objects.filter(doctor=account.pk), actor=actor.pk)
    provider.save(update_fields=["approved", "available_until"])
    audit("provider_approved" if approve else "provider_suspended", account.pk, actor.pk)
    return 200


def publish_policy(config, data, actor):
    field = f"{data['audience']}_policy"
    prior = getattr(config, field)
    body = data["body"]
    if prior.body == body:
        return 409
    row = DoctorChatPolicy.objects.create(
        audience=prior.audience, version=prior.version + 1, body=body, digest=policy_digest(body)
    )
    setattr(config, field, row)
    config.save(update_fields=[field])
    close_threads(DoctorThread.objects.all(), actor=actor.pk)
    audit("policy_published", row.pk, actor.pk)
    return 200


def change_hold(data, action, actor):
    case = get_object_or_404(GovernanceCase.objects.select_for_update(), pk=data["case"])
    thread = get_object_or_404(DoctorThread.objects.select_for_update(), pk=data["thread"])
    if thread.purged_at or action == "release" and case.state != GovernanceCase.State.CLOSED:
        return 409
    hold = DoctorChatHold.objects.filter(thread=thread, case=case).first()
    if action == "hold":
        if hold:
            if hold.released_at is None:
                return 409
            hold.released_at = None
            hold.save(update_fields=["released_at"])
        else:
            DoctorChatHold.objects.create(thread=thread, case=case)
    else:
        if not hold or hold.released_at:
            return 409
        hold.released_at = timezone.now()
        hold.save(update_fields=["released_at"])
    audit(f"retention_{action}", f"{thread.pk}:{case.pk}", actor.pk)
    return 200


@transaction.atomic
def submit(action, data, user):
    config = control(lock=True)
    if action == "provider":
        return save_provider(data, user)
    if action == "policy":
        return publish_policy(config, data, user)
    if action in ("hold", "release"):
        return change_hold(data, action, user)
    if action == "retention":
        config.retention_days = data["days"]
        config.retention_reference = data["reference"]
        config.save(update_fields=["retention_days", "retention_reference"])
        audit("retention_set", f"{config.retention_days}:{config.retention_reference}", user.pk)
        return 200
    if data["enabled"] and not deployment_allowed():
        return 409
    config.enabled = data["enabled"]
    config.save(update_fields=["enabled"])
    if not config.enabled:
        close_threads(DoctorThread.objects.all(), actor=user.pk)
        DoctorChatProvider.objects.update(available_until=None)
    audit("service_enabled" if config.enabled else "service_disabled", config.pk, user.pk)
    return 200


@never_cache
@require_http_methods(["GET", "POST"])
def console(request):
    user = request.user
    if (
        not user.is_authenticated
        or not user.is_active
        or user.role != "admin"
        or not user.has_perm(PERMISSION)
    ):
        return HttpResponseForbidden()
    config = control()
    status = 200
    forms_by_action = {
        key: form(
            initial={
                "enabled": config.enabled,
                "days": config.retention_days,
                "reference": config.retention_reference,
            }
        )
        for key, form in FORMS.items()
    }
    if request.method == "POST":
        action = request.POST.get("action")
        if action == "release" and not user.has_perm(REVIEW_PERMISSION):
            return HttpResponseForbidden()
        form_type = FORMS.get(action)
        if form_type is None:
            return HttpResponseForbidden()
        form = forms_by_action[action] = form_type(request.POST)
        status = submit(action, form.cleaned_data, user) if form.is_valid() else 400
        if status == 200:
            return redirect("portal-doctor-chat")
    now = timezone.now()
    rows = DoctorChatProvider.objects.select_related("account").order_by("account__full_name", "pk")
    providers = Paginator(rows, 25).get_page(request.GET.get("doctors"))
    valid = set(
        eligible_doctors().filter(pk__in=[row.pk for row in providers]).values_list("pk", flat=True)
    )
    for row in providers:
        row.online = (
            row.pk in valid and row.approved and row.available_until and row.available_until > now
        )
    consents = DoctorChatConsent.objects.select_related("thread", "policy").order_by("-pk")
    if request.GET.get("provider"):
        key = forms.UUIDField()
        try:
            consents = consents.filter(account=key.clean(request.GET["provider"]))
        except forms.ValidationError:
            consents = consents.none()
    return admin_template(
        request,
        "doctor_chat_admin.html",
        status=status,
        failed=status != 200,
        config=config,
        allowed=deployment_allowed(),
        control_forms=forms_by_action,
        providers=providers,
        reviewer=user.has_perm(REVIEW_PERMISSION),
        consents=Paginator(consents, 30).get_page(request.GET.get("consents")),
        policies=Paginator(DoctorChatPolicy.objects.order_by("audience", "-version"), 10).get_page(
            request.GET.get("policies")
        ),
        events=Paginator(DoctorChatAudit.objects.order_by("-pk"), 30).get_page(
            request.GET.get("events")
        ),
        counts=DoctorThread.objects.aggregate(
            total=Count("pk"), open=Count("pk", filter=Q(ended_at=None)), ended=Count("ended_at")
        ),
    )
