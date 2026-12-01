"""Local independent service workflows. No production connections or public guest endpoints."""
import math
import re
from datetime import datetime, time, timedelta
from django.db import transaction
from django.utils import timezone
from booking.contracts import BAGHDAD, uuid_text
from .booking_domain import BookingError
from .models import (Account, RepresentativeSlot, RepresentativeVisit, HomeProvider,
                     HomeRequest, EmergencyChat, EmergencyMessage, ApprovalAudit)


def require(account, *roles):
    if not account.approved or account.role not in roles:
        raise BookingError(403,"forbidden")


def fields(data, *keys):
    if set(data) != set(keys):
        raise ValueError("invalid fields")


def text(value, maximum, required=True):
    if not isinstance(value,str) or len(value)>maximum or (required and not value.strip()):
        raise ValueError("invalid text")
    return value.strip()


def clock(value):
    if not isinstance(value,str) or not re.fullmatch(r"(?:[01][0-9]|2[0-3]):[0-5][0-9]",value):
        raise ValueError("invalid time")
    return time.fromisoformat(value)


def future(value):
    if not isinstance(value,str) or len(value)>64:
        raise ValueError("invalid arrival")
    stamp=datetime.fromisoformat(value.replace("Z","+00:00"))
    if stamp.tzinfo is None or stamp<=timezone.now():
        raise ValueError("future arrival required")
    return stamp.astimezone(BAGHDAD)


def one(query, identifier):
    obj=query.filter(pk=uuid_text(identifier)).first()
    if obj is None:
        raise BookingError(404,"not_found")
    return obj


def page(query, value, transform):
    if type(value) is not int or not 0<=value<=10000:
        raise ValueError("invalid page")
    rows=list(query[value*50:value*50+51])
    return {"rows":[transform(row) for row in rows[:50]],"hasMore":len(rows)>50}


def label(account):
    return account.get_full_name() or account.username


def slot_row(slot):
    return {"id":str(slot.pk),"doctor":label(slot.doctor),"date":slot.day.isoformat(),
            "starts":slot.starts.isoformat(),"ends":slot.ends.isoformat(),"capacity":slot.capacity}


def visit_row(row):
    return {"id":str(row.pk),"doctor":label(row.doctor),"representative":label(row.representative),
            "date":row.day.isoformat(),"status":row.status,"arrival":row.arrival.isoformat() if row.arrival else None,"notes":row.notes}


@transaction.atomic
def rep_slot(account,data):
    require(account,"doctor")
    fields(data,"starts","ends","capacity")
    start,end=clock(data["starts"]),clock(data["ends"])
    cap=data["capacity"]
    if start>=end or type(cap) is not int or not 1<=cap<=30 or end<=timezone.localtime().time():
        raise ValueError("invalid slot")
    Account.objects.select_for_update().get(pk=account.pk)
    day=timezone.localdate()
    if RepresentativeSlot.objects.filter(doctor=account,day=day,starts__lt=end,ends__gt=start).exists():
        raise BookingError(409,"overlapping_slot")
    return slot_row(RepresentativeSlot.objects.create(doctor=account,day=day,starts=start,ends=end,capacity=cap))


def rep_directory(account,data):
    require(account,"representative")
    fields(data,"page")
    query=RepresentativeSlot.objects.select_related("doctor").filter(day=timezone.localdate(),ends__gt=timezone.localtime().time(),doctor__is_active=True,doctor__approval_status="approved",doctor__role="doctor").order_by("starts","id")
    return page(query,data["page"],slot_row)


@transaction.atomic
def rep_book(account,data):
    require(account,"representative")
    fields(data,"slot_id","notes")
    slot=one(RepresentativeSlot.objects.select_for_update(),data["slot_id"])
    # Serialize visits across different slots of the same doctor.
    doctor=Account.objects.select_for_update().get(pk=slot.doctor_id)
    if doctor.role!="doctor" or not doctor.approved or slot.day!=timezone.localdate() or slot.ends<=timezone.localtime().time():
        raise BookingError(409,"slot_unavailable")
    if RepresentativeVisit.objects.filter(doctor=doctor,representative=account,day=slot.day).exists():
        raise BookingError(409,"duplicate_visit")
    if slot.visits.filter(status__in=["pending","approved","completed"]).count()>=slot.capacity:
        raise BookingError(409,"capacity")
    return visit_row(RepresentativeVisit.objects.create(slot=slot,doctor=doctor,representative=account,day=slot.day,notes=text(data["notes"],500,False)))


def rep_list(account,data):
    require(account,"representative","doctor")
    fields(data,"page")
    query=RepresentativeVisit.objects.select_related("doctor","representative").order_by("-created_at","id")
    query=query.filter(doctor=account) if account.role=="doctor" else query.filter(representative=account)
    return page(query,data["page"],visit_row)


@transaction.atomic
def rep_decide(account,data):
    require(account,"doctor")
    fields(data,"id","status","arrival")
    row=one(RepresentativeVisit.objects.select_for_update().filter(doctor=account),data["id"])
    status=data["status"]
    if status=="approved" and row.status=="pending":
        stamp=future(data["arrival"])
        if stamp.date()!=row.day or not row.slot.starts<=stamp.time()<row.slot.ends:
            raise BookingError(409,"outside_schedule")
        row.arrival=stamp
    elif status=="rejected" and row.status=="pending" and data["arrival"] is None:
        pass
    elif status=="completed" and row.status=="approved" and row.arrival<=timezone.now() and data["arrival"] is None:
        pass
    else:
        raise BookingError(409,"invalid_transition")
    row.status=status
    row.save(update_fields=["status","arrival"])
    return visit_row(row)


def provider_directory(account,data):
    require(account,"patient")
    fields(data,"page")
    query=HomeProvider.objects.select_related("account").filter(active=True,subscription_expires_at__gt=timezone.now(),account__role="home_service_provider",account__is_active=True,account__approval_status="approved").order_by("account_id")
    return page(query,data["page"],lambda row:{"id":str(row.pk),"name":label(row.account),"kind":row.kind})


def home_row(row):
    return {"id":str(row.pk),"provider":label(row.provider.account),"patient":label(row.patient),"description":row.description,
            "address":row.address,"phone":row.phone,"latitude":row.latitude,"longitude":row.longitude,"status":row.status,
            "arrival":row.arrival.isoformat() if row.arrival else None}


@transaction.atomic
def home_create(account,data):
    require(account,"patient")
    fields(data,"provider_id","description","address","phone","latitude","longitude")
    provider=one(HomeProvider.objects.select_for_update(),data["provider_id"])
    if not provider.active or provider.subscription_expires_at<=timezone.now() or provider.account.role!="home_service_provider" or not provider.account.approved:
        raise BookingError(409,"provider_unavailable")
    phone=text(data["phone"],11)
    if not re.fullmatch(r"07[0-9]{9}",phone):
        raise ValueError("invalid phone")
    address=text(data["address"],500,False)
    lat,lon=data["latitude"],data["longitude"]
    if lat is None and lon is None:
        if not address:
            raise ValueError("location required")
    elif any(type(v) not in (int,float) or not math.isfinite(v) or not -maximum<=v<=maximum for v,maximum in ((lat,90),(lon,180))):
        raise ValueError("invalid coordinates")
    return home_row(HomeRequest.objects.create(patient=account,provider=provider,description=text(data["description"],4000),address=address,phone=phone,latitude=lat,longitude=lon))


def home_list(account,data):
    require(account,"patient","home_service_provider")
    fields(data,"page")
    query=HomeRequest.objects.select_related("provider__account","patient").order_by("-created_at","id")
    query=query.filter(patient=account) if account.role=="patient" else query.filter(provider_id=account.pk)
    return page(query,data["page"],home_row)


@transaction.atomic
def home_decide(account,data):
    require(account,"patient","home_service_provider")
    fields(data,"id","status","arrival")
    query=HomeRequest.objects.select_for_update()
    query=query.filter(patient=account) if account.role=="patient" else query.filter(provider_id=account.pk)
    row=one(query,data["id"])
    new=data["status"]
    if account.role=="patient":
        allowed=(row.status=="quoted" and new=="confirmed") or (row.status in ("pending","quoted","confirmed") and new=="cancelled")
        if not allowed or data["arrival"] is not None:
            raise BookingError(409,"invalid_transition")
    else:
        if not row.provider.active:
            raise BookingError(403,"forbidden")
        if row.status=="pending" and new=="quoted":
            if row.provider.subscription_expires_at<=timezone.now():
                raise BookingError(409,"provider_unavailable")
            stamp=future(data["arrival"])
            if stamp.date() not in (timezone.localdate(),timezone.localdate()+timedelta(days=1)):
                raise ValueError("invalid day")
            row.arrival=stamp
        elif (row.status,new) not in (("confirmed","en_route"),("en_route","arrived"),("arrived","completed")) or data["arrival"] is not None:
            raise BookingError(409,"invalid_transition")
    row.status=new
    row.save(update_fields=["status","arrival"])
    return home_row(row)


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


OPERATIONS={
    "rep_slot":rep_slot,"rep_directory":rep_directory,"rep_book":rep_book,"rep_list":rep_list,"rep_decide":rep_decide,
    "home_directory":provider_directory,"home_create":home_create,"home_list":home_list,"home_decide":home_decide,
    "chat_create":chat_create,"chat_list":chat_list,"chat_claim":chat_claim,"chat_send":chat_send,"chat_read":chat_read,"chat_close":chat_close,
    "admin_list":admin_list,"admin_approve":admin_approve,
}


def dispatch(account,data):
    fields(data,"action","data")
    action,payload=data["action"],data["data"]
    if not isinstance(action,str) or action not in OPERATIONS or not isinstance(payload,dict):
        raise ValueError("invalid operation")
    return OPERATIONS[action](account,payload)
