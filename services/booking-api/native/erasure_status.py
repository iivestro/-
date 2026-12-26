"""Only disclose coarse progress to the holder of a private receipt."""
from hashlib import sha256

from django.contrib.auth import authenticate
from django.db import transaction
from django.http import HttpResponse
from django.shortcuts import render
from django.utils.crypto import salted_hmac
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.debug import sensitive_post_parameters
from django.views.decorators.http import require_http_methods

from .limits import SharedAnonRateThrottle
from .models import Account, ErasureReceipt, Notice, PrivacyFollowup, Ticket, VerifiedErasure
from .admin_permissions import permitted, scopes_for


ELIGIBLE = {"talk_doctor", "patient", "doctor", "center_doctor", "medical_center", "representative",
            "home_service_provider", "hospital"}


def fingerprint(value):
    return sha256(value.encode()).hexdigest()


def notify_privacy_admins(number, title, detail):
    """Send a private inbox notice only to active admins authorized for privacy."""
    recipients = (account for account in Account.objects.filter(role="admin", is_active=True)
                  if permitted(scopes_for(account), "privacy"))
    Notice.objects.bulk_create([
        Notice(recipient=account, title=title, body=f"طلب رقم {number} · {detail}")
        for account in recipients
    ])


def register_locked(account):
    verified = VerifiedErasure.objects.filter(account=account).first()
    if not verified:
        ticket = Ticket.objects.create(
            owner=account, subject="طلب حذف الحساب — موثّق",
            body="تم التحقق من كلمة المرور. راجع قرار الاحتفاظ قبل التنفيذ وأبلغ صاحب الطلب.",
        )
        verified = VerifiedErasure.objects.create(account=account, ticket=ticket)
        notify_privacy_admins(ticket.pk, "طلب حذف حساب جديد", "ورد طلب موثّق؛ افتح قسم الخصوصية لمراجعة الحساب.")
    number = verified.ticket_id
    code = salted_hmac("hader.erasure", f"{account.pk}:{number}:{verified.verified_at.timestamp()}",
                       algorithm="sha256").hexdigest()[:32]
    PrivacyFollowup.objects.update_or_create(ticket_number=number, defaults={"lookup": fingerprint(code)})
    return {"id": number, "status": "requested", "receipt": code}


def progress(code):
    row = PrivacyFollowup.objects.filter(lookup=fingerprint(code.strip())).first()
    if not row:
        return "تعذر التحقق من الرمز."
    result = ErasureReceipt.objects.filter(pk=row.pk).first()
    if result and result.completed_at:
        return "حُذف الحساب وبياناته من التخزين النشط. تخضع النسخ الاحتياطية لسياسة الاحتفاظ."
    if result:
        return "أزيل الحساب وما زالت معالجة الملفات جارية."
    if row.queued_at:
        return "أُحيل الطلب للتنفيذ بعد تدقيق قرار الاحتفاظ."
    return "الطلب قيد مراجعة سياسة الاحتفاظ."


class PublicLimit(SharedAnonRateThrottle):
    rate = "12/min"
    def get_cache_key(self, request, view):
        return "public-erasure:" + self.get_ident(request)


@transaction.atomic
def external_request(request):
    from .views import identifier
    name = request.POST.get("identifier", "").strip()
    password = request.POST.get("password", "")
    if not (0 < len(name) <= 150 and 0 < len(password) <= 128 and request.POST.get("confirm") == "yes"):
        return None
    account = authenticate(request, username=identifier(name), password=password)
    if not account or account.role not in ELIGIBLE or account.is_staff or account.is_superuser:
        return None
    locked = Account.objects.select_for_update().filter(
        pk=account.pk, password=account.password, role=account.role, is_active=True,
        is_staff=False, is_superuser=False,
    ).first()
    return register_locked(locked) if locked else None


@never_cache
@sensitive_post_parameters()
@csrf_protect
@require_http_methods(["GET", "POST"])
def deletion_page(request):
    message, receipt = "", None
    if request.method == "POST":
        if not PublicLimit().allow_request(request, None):
            return HttpResponse("طلبات كثيرة. حاول لاحقاً.", status=429)
        if request.POST.get("action") == "status":
            message = progress(request.POST.get("code", "")[:64])
        else:
            receipt = external_request(request)
            if not receipt:
                message = "تعذر تسجيل الطلب. تحقق من بيانات الدخول والتأكيد أو تواصل مع الدعم."
    response = render(request, "deletion.html", {"message": message, "receipt": receipt})
    response["Content-Security-Policy"] = "default-src 'none'; style-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"
    response["Referrer-Policy"] = "no-referrer"
    return response
