"""home service operations."""
import math
import re
from datetime import timedelta
from django.db import transaction
from django.utils import timezone
from ..booking_domain import BookingError
from ..models import HomeProvider, HomeRequest
from .common import require, fields, text, future, one, page, label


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
