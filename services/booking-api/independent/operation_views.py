from django.views.decorators.http import require_POST
from .booking_views import handle
from .operations import dispatch


@require_POST
def service(request):
    return handle(request,dispatch)
