import os

from django.core.wsgi import get_wsgi_application
from django.http import JsonResponse
from django.urls import path
from django.views.decorators.cache import cache_control
from django.views.decorators.http import require_GET

from ranking import related


@require_GET
@cache_control(public=True, max_age=300)
def directory(request):
    rows = related(request.GET.get("page", ""))
    return JsonResponse(rows or [], safe=False, status=404 if rows is None else 200)


urlpatterns = [path("related", directory)]
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "settings")
application = get_wsgi_application()
