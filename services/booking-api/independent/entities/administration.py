from uuid import uuid4
from django.db import models
from .accounts import Account


class ApprovalAudit(models.Model):
    actor = models.ForeignKey(Account,on_delete=models.PROTECT,related_name="approval_actions")
    target = models.ForeignKey(Account,on_delete=models.PROTECT,related_name="approval_history")
    before = models.CharField(max_length=16)
    after = models.CharField(max_length=16)
    created_at = models.DateTimeField(auto_now_add=True)
