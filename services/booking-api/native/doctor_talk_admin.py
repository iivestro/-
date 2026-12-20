"""Arabic administration over service metadata. No access to messages or images."""
from django import forms
from django.core.paginator import Paginator
from django.db import transaction
from django.db.models import Count, Q
from django.http import HttpResponseForbidden
from django.shortcuts import get_object_or_404, redirect
from django.utils import timezone
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_http_methods

from .admin_accounts_portal import admin_template
from .doctor_talk import (
    DOCTOR_ROLES, audit, available_doctors, close_rooms, latest_terms, policy, qualified_doctors, service_ready, service_blockers,
)
from .doctor_talk_terms import terms_digest
from .models import (
    Account, DoctorTalkCase, DoctorTalkConsent, DoctorTalkEvent, DoctorTalkProvider,
    DoctorTalkRoom, DoctorTalkTerms,
)


CONSENT_REVIEW = "native.review_doctortalkconsent"
CASE_REVIEW = "native.review_governancecase"


class SwitchForm(forms.Form):
    enabled = forms.TypedChoiceField(label="حالة الخدمة", choices=[("0", "معطّلة"), ("1", "مفعّلة")],
                                     coerce=lambda value: value == "1")


class ProviderForm(forms.Form):
    doctor = forms.UUIDField(label="معرّف حساب الطبيب")
    approved = forms.TypedChoiceField(label="صلاحية الطبيب للخدمة",
                                      choices=[("1", "تفعيل"), ("0", "تعليق")],
                                      coerce=lambda value: value == "1")


class TermsForm(forms.Form):
    audience = forms.ChoiceField(label="الطرف", choices=DoctorTalkTerms._meta.get_field("audience").choices)
    version = forms.SlugField(label="رقم الإصدار", max_length=40)
    title = forms.CharField(label="عنوان الإقرار", max_length=160)
    text = forms.CharField(label="نص الإقرار", max_length=12000, widget=forms.Textarea)


class RetentionForm(forms.Form):
    days = forms.IntegerField(label="مدة الاحتفاظ بالأيام", min_value=1, max_value=36500)
    reference = forms.SlugField(label="مرجع قرار اعتماد الاحتفاظ", max_length=90)


class CaseForm(forms.Form):
    room = forms.UUIDField(label="معرّف المحادثة")
    kind = forms.ChoiceField(label="نوع المعاملة", choices=DoctorTalkCase._meta.get_field("kind").choices)
    reference = forms.SlugField(label="مرجع المعاملة، دون بيانات طبية", max_length=90)


class ReleaseForm(forms.Form):
    case = forms.IntegerField(min_value=1, max_value=2**63 - 1, widget=forms.HiddenInput)
    reference = forms.SlugField(label="مرجع قرار رفع الحفظ", max_length=90)


def change_switch(request, state, data):
    if data["enabled"] and not service_ready(request):
        return 409
    state.enabled = data["enabled"]
    state.save(update_fields=["enabled"])
    if not state.enabled:
        DoctorTalkProvider.objects.filter(available_until__isnull=False).update(available_until=None)
        close_rooms(DoctorTalkRoom.objects.filter(ended_at__isnull=True), request.user, "service_closed")
    audit(request.user, "service_enabled" if state.enabled else "service_disabled")
    return 200


def change_provider(user, data):
    doctor = get_object_or_404(Account.objects.select_for_update(), pk=data["doctor"], role__in=DOCTOR_ROLES, archived_at__isnull=True)
    if data["approved"] and not qualified_doctors().filter(pk=doctor.pk).exists():
        return 409
    provider, _ = DoctorTalkProvider.objects.get_or_create(doctor=doctor)
    provider.approved = data["approved"]
    provider.available_until = None
    provider.save(update_fields=["approved", "available_until"])
    if not provider.approved:
        close_rooms(DoctorTalkRoom.objects.filter(doctor_id=doctor.pk, ended_at__isnull=True),
                    user, "provider_closed")
    audit(user, "provider_approved" if provider.approved else "provider_suspended", doctor.pk)
    return 200


def publish_terms(user, data):
    if DoctorTalkTerms.objects.filter(audience=data["audience"], version=data["version"]).exists():
        return 409
    terms = DoctorTalkTerms.objects.create(**data, digest=terms_digest(data["title"], data["text"]))
    audit(user, "terms_published", terms.pk)
    return 200


def change_retention(user, state, data):
    state.retention_days = data["days"]
    state.retention_reference = data["reference"]
    state.save(update_fields=["retention_days", "retention_reference"])
    audit(user, "retention_recorded", data["reference"])
    return 200


def open_case(user, data):
    room = get_object_or_404(DoctorTalkRoom.objects.select_for_update(), pk=data.pop("room"))
    case = DoctorTalkCase.objects.create(room=room, **data)
    audit(user, "case_opened", case.pk)
    return 200


def release_case(user, data):
    case = get_object_or_404(DoctorTalkCase.objects.select_for_update(), pk=data["case"], resolved_at=None)
    case.resolved_at = timezone.now()
    case.release_reference = data["reference"]
    case.save(update_fields=["resolved_at", "release_reference"])
    audit(user, "case_resolved", case.pk)
    return 200


FORMS = {
    "switch": SwitchForm, "provider": ProviderForm, "terms": TermsForm,
    "retention": RetentionForm, "case": CaseForm, "release": ReleaseForm,
}


@transaction.atomic
def change(request):
    action = request.POST.get("action")
    form_type = FORMS.get(action)
    if form_type is None:
        return 400
    if action in {"retention", "release", "terms"} and not request.user.has_perm(CASE_REVIEW):
        return 403
    form = form_type(request.POST)
    if not form.is_valid():
        return 400
    state = policy(lock=True)
    data = form.cleaned_data
    user = request.user
    handlers = {
        "switch": lambda: change_switch(request, state, data),
        "provider": lambda: change_provider(user, data),
        "terms": lambda: publish_terms(user, data),
        "retention": lambda: change_retention(user, state, data),
        "case": lambda: open_case(user, data),
        "release": lambda: release_case(user, data),
    }
    return handlers[action]()


def consent_page(request):
    if request.GET.get("tab") != "consents":
        return None
    rows = DoctorTalkConsent.objects.select_related("terms", "room").order_by("-pk")
    return Paginator(rows, 20).get_page(request.GET.get("page"))


@never_cache
@csrf_protect
@require_http_methods(["GET", "POST"])
def console(request):
    user = request.user
    if not user.is_authenticated or not user.is_active or user.role != "admin":
        return HttpResponseForbidden()
    may_review = user.has_perm(CONSENT_REVIEW)
    if request.GET.get("tab") == "consents":
        if not may_review:
            return HttpResponseForbidden()
        audit(user, "evidence_viewed")
        return admin_template(request, "doctor_talk_evidence.html", evidence=consent_page(request))
    status = 200
    if request.method == "POST":
        status = change(request)
        if status == 403:
            return HttpResponseForbidden()
        if status == 200:
            return redirect("portal-doctor-talk")
    advanced = request.GET.get("tab") == "operations"
    if advanced and not user.has_perm(CASE_REVIEW):
        return HttpResponseForbidden()
    if not advanced:
        providers = DoctorTalkProvider.objects.filter(doctor__role__in=DOCTOR_ROLES, doctor__archived_at__isnull=True).select_related("doctor").order_by("doctor__full_name", "doctor_id")
        return admin_template(request, "doctor_talk_admin.html", status=status, failed=status != 200,
                              providers=Paginator(providers, 30).get_page(request.GET.get("providers")))
    state = policy()
    blockers = service_blockers(request)
    ready = not blockers
    counts = DoctorTalkRoom.objects.aggregate(
        total=Count("id"), started=Count("id", filter=Q(started_at__isnull=False)),
        ended=Count("id", filter=Q(ended_at__isnull=False)),
    )
    providers = DoctorTalkProvider.objects.filter(doctor__role__in=DOCTOR_ROLES, doctor__archived_at__isnull=True).select_related("doctor").order_by("doctor__full_name", "doctor_id")
    return admin_template(
        request, "doctor_talk_operations.html", status=status, failed=status != 200,
        state=state, ready=ready, counts=counts, blockers=blockers,
        available=set(available_doctors(latest_terms('doctor')).values_list('doctor_id', flat=True))
        if ready and state.enabled else set(),
        may_review=may_review, may_manage=user.has_perm(CASE_REVIEW), switch=SwitchForm(initial={"enabled": "1" if state.enabled else "0"}),
        provider_form=ProviderForm(), terms_form=TermsForm(), retention_form=RetentionForm(),
        case_form=CaseForm(),
        providers=Paginator(providers, 30).get_page(request.GET.get("providers")),
        cases=Paginator(DoctorTalkCase.objects.order_by("-pk"), 30).get_page(request.GET.get("cases")),
        events=Paginator(DoctorTalkEvent.objects.order_by("-pk"), 30).get_page(request.GET.get("events")),
        versions=DoctorTalkTerms.objects.order_by("-pk")[:30],
    )
