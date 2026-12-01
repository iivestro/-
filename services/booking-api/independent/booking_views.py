import json
from django.core.exceptions import RequestDataTooBig
from django.db import IntegrityError, OperationalError
from django.views.decorators.http import require_POST
from booking.views import unique_object, invalid_constant
from .views import active_account, reply
from . import booking_domain


def handle(request, operation):
    account = active_account(request)
    if account is None:
        return reply({"error": "unauthorized"}, 401)
    if request.content_type != "application/json":
        return reply({"error": "invalid_request"}, 415)
    try:
        raw = request.body
        if len(raw) > 8192:
            return reply({"error": "request_too_large"}, 413)
        data = json.loads(raw, object_pairs_hook=unique_object, parse_constant=invalid_constant)
        if not isinstance(data, dict):
            raise ValueError()
        return reply({"success": True, "data": operation(account, data)})
    except RequestDataTooBig:
        return reply({"error": "request_too_large"}, 413)
    except booking_domain.BookingError as error:
        return reply({"error": error.code}, error.status)
    except (ValueError, TypeError, KeyError, OverflowError, RecursionError):
        return reply({"error": "invalid_request"}, 400)
    except IntegrityError:
        return reply({"error": "booking_conflict"}, 409)
    except OperationalError:
        return reply({"error": "temporarily_unavailable"}, 503)


@require_POST
def create(request):
    return handle(request, booking_domain.create)


@require_POST
def decide(request):
    return handle(request, booking_domain.decide)


def list_action(account, data):
    if set(data) != {"page"}:
        raise ValueError()
    return booking_domain.list_owned(account, data["page"])


@require_POST
def list_owned(request):
    return handle(request, list_action)
