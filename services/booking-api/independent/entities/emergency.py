from uuid import uuid4
from django.db import models
from .accounts import Account


class EmergencyChat(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    patient = models.ForeignKey(Account,on_delete=models.PROTECT,related_name="emergency_chats")
    doctor = models.ForeignKey(Account,on_delete=models.PROTECT,related_name="assigned_emergencies",null=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["patient"],name="ind_one_open_chat")]


class EmergencyMessage(models.Model):
    chat = models.ForeignKey(EmergencyChat,on_delete=models.CASCADE,related_name="messages")
    sender = models.ForeignKey(Account,on_delete=models.PROTECT)
    text = models.CharField(max_length=2000)
    created_at = models.DateTimeField(auto_now_add=True)
