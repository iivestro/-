"""Remove directory accounts without deleting historical bookings or medical records."""
from django.db import transaction
from django.http import HttpResponseForbidden
from django.shortcuts import get_object_or_404, redirect
from django.urls import reverse
from django.utils import timezone
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_POST

from .models import Account, Appointment, Clinic, HomeProvider, HomeRequest

ROLES = ("doctor", "center_doctor", "medical_center", "home_service_provider")


@never_cache
@csrf_protect
@require_POST
@transaction.atomic
def archive(request, account_id):
    if not request.user.is_authenticated or not request.user.is_active or request.user.role != "admin":
        return HttpResponseForbidden()
    account = get_object_or_404(Account.objects.select_for_update(), pk=account_id,
                               role__in=ROLES, archived_at__isnull=True)
    target = reverse("portal-accounts", query={"role": account.role})
    if account.role == "home_service_provider":
        provider = HomeProvider.objects.filter(account=account).first()
        category = "laboratory" if provider and provider.kind == "lab" else "nursing"
        target = reverse("portal-section", args=["home-admin"], query={"kind": category})
    if request.POST.get("confirm") != "yes":
        request.session["portal_access_error"] = "أكد الحذف أولاً."
        return redirect(target)
    if account.role == "medical_center" and Clinic.objects.filter(
            center=account, doctor__archived_at__isnull=True).exists():
        request.session["portal_access_error"] = "احذف أطباء المركز أولاً قبل حذف المركز."
        return redirect(target)
    list(Clinic.objects.select_for_update().filter(doctor=account).values_list("pk", flat=True))
    if Appointment.objects.filter(clinic__doctor=account, status__in=("pending", "confirmed")).exists() or (
            HomeRequest.objects.filter(provider__account=account)
            .exclude(status__in=("completed", "cancelled", "rejected", "results_ready")).exists()):
        request.session["portal_access_error"] = "ألغِ أو أكمل الحجوزات القائمة قبل حذف مقدم الخدمة."
        return redirect(target)
    account.set_portal_access(False)
    account.archived_at = timezone.now()
    account.save(update_fields=["archived_at"])
    request.admin_activity = "حذف مقدم خدمة (أرشفة)"
    request.session["provider_archive_notice"] = "تم حذف مقدم الخدمة من القوائم مع حفظ السجلات السابقة."
    return redirect(target)
