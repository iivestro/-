from django.db import transaction
from rest_framework.response import Response
from rest_framework.views import APIView

from .care import one, read, require
from .home_admin import ApprovalForm
from .models import Account
from .provider_credentials import can_activate


MANAGED_ROLES = ("doctor", "center_doctor", "medical_center")


class AccountAccess(APIView):
    @transaction.atomic
    def put(self, request, pk):
        require(request, "admin")
        approved = read(ApprovalForm, request)["approved"]
        account = one(Account.objects.select_for_update(), pk=pk, role__in=MANAGED_ROLES, archived_at__isnull=True)
        if approved and (not account.has_usable_password() or not can_activate(account)):
            return Response(status=409)
        account.set_portal_access(approved)
        return Response(status=204)
