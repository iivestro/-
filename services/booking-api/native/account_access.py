from django.db import transaction
from rest_framework.response import Response
from rest_framework.views import APIView

from .retired_services import archive_emergency_enabled
from .care import one, read, require
from .home_admin import ApprovalForm
from .models import Account


MANAGED_ROLES = ("doctor", "center_doctor", "medical_center", "emergency_doctor")


class AccountAccess(APIView):
    @transaction.atomic
    def put(self, request, pk):
        require(request, "admin")
        approved = read(ApprovalForm, request)["approved"]
        roles = tuple(role for role in MANAGED_ROLES if archive_emergency_enabled() or role != "emergency_doctor")
        account = one(Account.objects.select_for_update(), pk=pk, role__in=roles)
        if approved and not account.has_usable_password():
            return Response(status=409)
        account.set_portal_access(approved)
        return Response(status=204)
