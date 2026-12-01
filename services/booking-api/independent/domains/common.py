from datetime import datetime, time
import re
from django.utils import timezone
from booking.contracts import BAGHDAD, uuid_text
from ..booking_domain import BookingError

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
