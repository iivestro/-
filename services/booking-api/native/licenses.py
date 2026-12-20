"""Retired electronic licensing routes. Historical evidence is not deleted."""
from django.conf import settings
from django.http import HttpResponse, HttpResponseForbidden
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_GET, require_http_methods


def retired(request):
    user = request.user
    if not user.is_authenticated or not user.is_active or user.role != "admin" or not settings.HADER_ADMIN_MFA_REQUIRED:
        return HttpResponseForbidden()
    return HttpResponse("أُلغي التحقق الإلكتروني. يتم الاعتماد في المكتب.", status=410)


@never_cache
@csrf_protect
@require_http_methods(["GET", "POST"])
def console(request):
    return retired(request)


@never_cache
@require_GET
def download(request, pk):
    return retired(request)
