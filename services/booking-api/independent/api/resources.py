"""Shared resource transport, with authorization delegated to each domain."""
import json
from django.core.exceptions import RequestDataTooBig
from django.db import IntegrityError, OperationalError
from booking.views import unique_object, invalid_constant
from ..views import active_account, reply
from ..booking_domain import BookingError


def resource(methods, id_field=None):
    def endpoint(request, **kwargs):
        if request.method not in methods:
            result = reply({"error":"method_not_allowed"},405)
            result["Allow"] = ", ".join(methods)
            return result
        actor = active_account(request)
        if actor is None:
            return reply({"error":"unauthorized"},401)
        try:
            if request.method == "GET":
                if set(request.GET)-{"page"} or len(request.GET.getlist("page"))>1 or request.body:
                    raise ValueError()
                raw=request.GET.get("page","0")
                if not raw.isascii() or not raw.isdecimal() or len(raw)>5 or int(raw)>10000:
                    raise ValueError()
                data={"page":int(raw)}
            else:
                if request.GET:
                    raise ValueError()
                if request.method=="DELETE" and not request.body:
                    data={}
                else:
                    if request.content_type!="application/json":
                        return reply({"error":"unsupported_content_type"},415)
                    raw=request.body
                    if len(raw)>8192:
                        return reply({"error":"request_too_large"},413)
                    data=json.loads(raw,object_pairs_hook=unique_object,parse_constant=invalid_constant)
                    if not isinstance(data,dict):
                        raise ValueError()
            if id_field:
                if id_field in data:
                    raise ValueError()
                data[id_field]=str(kwargs["resource_id"])
            operation,status=methods[request.method]
            return reply({"success":True,"data":operation(actor,data)},status)
        except RequestDataTooBig:
            return reply({"error":"request_too_large"},413)
        except BookingError as error:
            return reply({"error":error.code},error.status)
        except (ValueError,TypeError,KeyError,AttributeError,OverflowError,RecursionError):
            return reply({"error":"invalid_request"},400)
        except IntegrityError:
            return reply({"error":"resource_conflict"},409)
        except OperationalError:
            return reply({"error":"temporarily_unavailable"},503)
    return endpoint
