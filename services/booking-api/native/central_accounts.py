"""Only administrators provision these identities. Existing administrators are protected by default."""

import base64
import secrets
from uuid import uuid4

from django import forms
from django.conf import settings
from django.contrib.auth.password_validation import validate_password
from django.core.paginator import Paginator
from django.db import IntegrityError, transaction
from django.http import HttpResponseForbidden
from django.shortcuts import get_object_or_404, redirect
from django.utils import timezone
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_http_methods

from .admin_accounts_portal import admin_template
from .admin_mfa import admin_cipher
from .admin_permissions import SCOPES, scopes_for
from .user_management_gate import SESSION_KEY as GATE_SESSION, unlock, unlocked
from .doctor_talk_admin import change_provider
from .manual_credentials import OfficeApprovalForm, record_review
from .models import (
    Account,
    AdminAuthenticator,
    AdministrationEvent,
    Delegation,
    DoctorTalkProvider, DoctorTalkRoom,
)


class IdentityForm(forms.Form):
    full_name = forms.CharField(label="الاسم الكامل", max_length=150)
    email = forms.EmailField(label="البريد الإلكتروني", max_length=150)
    specialty = forms.CharField(label="التخصص", max_length=180)
    password = forms.CharField(
        label="كلمة المرور",
        min_length=10,
        max_length=128,
        strip=False,
        widget=forms.PasswordInput,
    )
    confirmation = forms.CharField(
        label="تأكيد كلمة المرور",
        max_length=128,
        strip=False,
        widget=forms.PasswordInput,
    )

    def __init__(self, account, talk, *args):
        self.account = account
        super().__init__(
            *args, initial=dict(full_name=account.full_name, email=account.email)
        )
        if not talk:
            del self.fields["specialty"]
            self.fields["permissions"] = forms.MultipleChoiceField(label="صلاحيات الوصول", choices=SCOPES,
                widget=forms.CheckboxSelectMultiple, required=False)
            if not account._state.adding:
                self.initial["permissions"] = Delegation.objects.filter(account=account).values_list("permissions", flat=True).first() or []
        elif not account._state.adding:
            self.initial["specialty"] = account.doctortalkprovider.specialty
        if not account._state.adding:
            self.fields["password"].required = self.fields["confirmation"].required = (
                False
            )
            self.fields["password"].label = "كلمة مرور جديدة (اختياري)"

    def clean(self):
        data = super().clean()
        email = data.get("email", "").lower()
        if (
            Account.objects.exclude(pk=self.account.pk)
            .filter(username__iexact=email)
            .exists()
        ):
            self.add_error("email", "البريد مستخدم.")
        data["email"] = email
        if data.get("password") != data.get("confirmation"):
            self.add_error("confirmation", "كلمتا المرور غير متطابقتين.")
        return data


def save_identity(account, data, actor, talk, new):
    account.username = account.email = data["email"]
    account.full_name = data["full_name"]
    if data["password"]:
        validate_password(data["password"], account)
        account.set_password(data["password"])
    account.session_revision = uuid4()
    account.save()
    if talk:
        DoctorTalkProvider.objects.update_or_create(
            doctor=account,
            defaults={"specialty": data["specialty"], "available_until": None},
        )
    elif new:
        Delegation.objects.create(account=account, creator=actor, permissions=data["permissions"])
        key = secrets.token_bytes(20)
        AdminAuthenticator.objects.create(
            account=account, encrypted_key=admin_cipher().encrypt(key)
        )
        return base64.b32encode(key).decode()
    else:
        Delegation.objects.filter(account=account).update(permissions=data["permissions"])


@never_cache
@csrf_protect
@require_http_methods(["GET", "POST"])
@transaction.atomic
def identities(request, pk=None, talk=False):
    actor = request.user
    if (
        not actor.is_authenticated
        or not actor.is_active
        or actor.role != "admin"
        or not settings.HADER_ADMIN_MFA_REQUIRED
    ):
        return HttpResponseForbidden()
    if not talk:
        if scopes_for(actor) is not None:
            return HttpResponseForbidden()
        if request.method == "POST" and request.POST.get("action") == "lock":
            request.session.pop(GATE_SESSION, None)
            return redirect("managers")
        if request.method == "POST" and request.POST.get("action") == "unlock":
            error = unlock(request, request.POST.get("gate_code", ""))
            if not error:
                return redirect("manager", pk=pk) if pk else redirect("managers")
            return admin_template(request, "user_management_unlock.html", status=403, error=error)
        if not unlocked(request):
            return admin_template(request, "user_management_unlock.html",
                                  status=403 if request.method == "POST" else 200)
    role = "talk_doctor" if talk else "admin"
    rows = Account.objects.filter(role=role, archived_at__isnull=True)
    account = (
        get_object_or_404(rows.select_for_update(), pk=pk)
        if pk
        else Account(role=role, is_active=not talk)
    )
    protected = (
        pk
        and not talk
        and (pk == actor.pk or not Delegation.objects.filter(account=account).exists())
    )
    post = request.method == "POST"
    if post and protected:
        return HttpResponseForbidden()
    form = IdentityForm(account, talk, request.POST if post else None)
    action = request.POST.get("action")
    office = OfficeApprovalForm(request.POST if post and talk and (not pk or action == "enable") else None)
    target = "portal-doctor-talk" if talk else "managers"
    if post and pk and action == "archive":
        if request.POST.get("confirm") != "yes":
            form.add_error(None, "أكد حذف الحساب.")
        elif talk and DoctorTalkRoom.objects.filter(doctor_id=account.pk, ended_at__isnull=True).exists():
            form.add_error(None, "أنه المحادثات القائمة قبل حذف الطبيب.")
        else:
            account.set_portal_access(False)
            if talk and change_provider(actor, dict(doctor=pk, approved=False)) != 200:
                transaction.set_rollback(True)
                return HttpResponseForbidden()
            account.archived_at = timezone.now()
            account.save(update_fields=["archived_at"])
            request.admin_activity = "حذف حساب (أرشفة)"
            return redirect(target)
    elif post and pk and action in ("enable", "disable"):
        active = action == "enable"
        request.admin_activity = "تفعيل" if active else "تعليق"
        if talk and active and not office.is_valid():
            form.add_error(None, "أكد الاعتماد المكتبي وأدخل تاريخ صلاحية سارياً.")
        else:
            if talk and active:
                record_review(account, actor, office.cleaned_data["office_expires"])
            account.set_portal_access(active)
            if (
                not talk
                or change_provider(actor, dict(doctor=pk, approved=active)) == 200
            ):
                return redirect(target)
            transaction.set_rollback(True)
            return HttpResponseForbidden()
    elif post and action == "save" and form.is_valid() and (not talk or pk or office.is_valid()):
        request.admin_activity = (
            "إنشاء"
            if not pk
            else (
                "تغيير كلمة المرور"
                if form.cleaned_data["password"]
                else "تعديل البيانات"
            )
        )
        try:
            with transaction.atomic():
                secret = save_identity(account, form.cleaned_data, actor, talk, not pk)
                if talk and not pk:
                    record_review(account, actor, office.cleaned_data["office_expires"])
                    account.set_portal_access(True)
                    if change_provider(actor, dict(doctor=account.pk, approved=True)) != 200:
                        raise forms.ValidationError("تعذر اعتماد الطبيب.")
        except forms.ValidationError:
            form.add_error("password", "اختر كلمة مرور قوية لا تشبه بيانات الحساب.")
        except IntegrityError:
            form.add_error(None, "تعذر الحفظ، تحقق من البريد الإلكتروني.")
        else:
            if secret:
                return admin_template(request, "identities.html", secret=secret)
            return redirect(target)
    logs = (
        AdministrationEvent.objects.filter(actor_id=pk).order_by("-pk")
        if pk and not talk
        else ()
    )
    return admin_template(
        request,
        "identities.html",
        status=400 if post else 200,
        form=form,
        editing=pk,
        account=account,
        protected=protected,
        talk=talk,
        office=office,
        admins=rows.order_by("full_name", "pk") if not pk and not talk else (),
        events=Paginator(logs, 30).get_page(request.GET.get("page")),
    )
