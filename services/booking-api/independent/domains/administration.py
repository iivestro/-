"""administration service operations."""
from django.db import transaction
from django.utils import timezone
from ..booking_domain import BookingError
from ..models import Account, ApprovalAudit
from .common import require, fields, one, page, label


def admin_require(account):
    require(account,"admin")
    if not account.is_staff:
        raise BookingError(403,"forbidden")


def admin_list(account,data):
    admin_require(account)
    fields(data,"page")
    query=Account.objects.exclude(role="admin").exclude(is_superuser=True).exclude(is_staff=True).order_by("username","id")
    return page(query,data["page"],lambda row:{"id":str(row.pk),"name":label(row),"role":row.role,"approval_status":row.approval_status})


@transaction.atomic
def admin_approve(account,data):
    admin_require(account)
    fields(data,"id","status")
    target=one(Account.objects.select_for_update().exclude(role="admin").exclude(is_staff=True).exclude(is_superuser=True),data["id"])
    status=data["status"]
    if status not in ("approved","rejected","suspended"):
        raise ValueError("invalid status")
    if status!=target.approval_status:
        ApprovalAudit.objects.create(actor=account,target=target,before=target.approval_status,after=status)
        target.approval_status=status
        target.save(update_fields=["approval_status"])
    return {"id":str(target.pk),"approval_status":status}
