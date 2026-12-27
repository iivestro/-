"""Shared care API authorization, validation, and pagination."""
from rest_framework import serializers
from rest_framework.exceptions import NotFound, PermissionDenied
from rest_framework.pagination import CursorPagination


def require(request, *roles):
    if request.user.role not in roles:
        raise PermissionDenied()


def lock_active_patient(request):
    """Serialize new care requests with administrative patient account closure."""
    from .models import Account

    # EXISTS still takes the row lock without reading or instantiating the
    # account's unrelated fields. Archival continues to serialize on that row.
    if not Account.objects.select_for_update().filter(
            pk=request.user.pk, role="patient", is_active=True, archived_at__isnull=True).exists():
        raise PermissionDenied()


def read(form, request):
    serializer = form(data=request.data)
    serializer.is_valid(raise_exception=True)
    return serializer.validated_data


class Pages(CursorPagination):
    page_size = 50
    ordering = "-id"


def listing(request, rows, *columns):
    pages = Pages()
    result = pages.paginate_queryset(rows.values(*columns), request)
    return pages.get_paginated_response(result)


def one(rows, **criteria):
    row = rows.filter(**criteria).first()
    if row is None:
        raise NotFound()
    return row


class TextForm(serializers.Serializer):
    body = serializers.CharField(max_length=2000)
