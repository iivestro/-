"""emergency service operations."""
from django.db import transaction
from django.utils import timezone
from ..booking_domain import BookingError
from ..models import Account, EmergencyChat, EmergencyMessage
from .common import require, fields, text, one, page


def chat_row(chat):
    return {"id":str(chat.pk),"assigned":chat.doctor_id is not None}


@transaction.atomic
def chat_create(account,data):
    require(account,"patient")
    fields(data)
    Account.objects.select_for_update().get(pk=account.pk)
    chat,_=EmergencyChat.objects.get_or_create(patient=account)
    return chat_row(chat)


def chat_list(account,data):
    require(account,"patient","emergency_doctor")
    fields(data,"page")
    from django.db.models import Q
    query=EmergencyChat.objects.order_by("created_at","id")
    query=query.filter(patient=account) if account.role=="patient" else query.filter(Q(doctor=account)|Q(doctor__isnull=True))
    return page(query,data["page"],chat_row)


@transaction.atomic
def chat_claim(account,data):
    require(account,"emergency_doctor")
    fields(data,"id")
    chat=one(EmergencyChat.objects.select_for_update(),data["id"])
    if chat.doctor_id not in (None,account.pk):
        raise BookingError(404,"not_found")
    chat.doctor=account
    chat.save(update_fields=["doctor"])
    return chat_row(chat)


def own_chat(account,identifier,lock=False):
    require(account,"patient","emergency_doctor")
    query=EmergencyChat.objects.select_for_update() if lock else EmergencyChat.objects.all()
    return one(query.filter(patient=account) if account.role=="patient" else query.filter(doctor=account),identifier)


@transaction.atomic
def chat_send(account,data):
    fields(data,"id","text")
    chat=own_chat(account,data["id"],True)
    message=EmergencyMessage.objects.create(chat=chat,sender=account,text=text(data["text"],2000))
    return {"id":message.pk}


def chat_read(account,data):
    fields(data,"id","page")
    chat=own_chat(account,data["id"])
    query=chat.messages.select_related("sender").order_by("created_at","id")
    return page(query,data["page"],lambda row:{"id":row.pk,"role":row.sender.role,"text":row.text,"created_at":row.created_at.isoformat()})


@transaction.atomic
def chat_close(account,data):
    require(account,"emergency_doctor")
    fields(data,"id")
    chat=own_chat(account,data["id"],True)
    # Only the synthetic local model; cascade deletes its text messages.
    chat.delete()
    return {"closed":True}
