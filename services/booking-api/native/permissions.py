from django.utils.timezone import localdate
from rest_framework.permissions import IsAuthenticated


class CurrentMembership(IsAuthenticated):
    def has_permission(self, request, view):
        if not super().has_permission(request, view):
            return False
        membership = getattr(request.user, "membership", None)
        return membership is None or membership.starts <= localdate() <= membership.ends
