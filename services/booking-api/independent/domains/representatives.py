"""representatives service operations."""
from django.db import transaction
from django.utils import timezone
from ..booking_domain import BookingError
from ..models import Account, RepresentativeSlot, RepresentativeVisit
from .common import require, fields, text, clock, future, one, page, label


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
