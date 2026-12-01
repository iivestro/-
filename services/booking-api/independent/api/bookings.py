from django.urls import path
from .. import booking_domain as service
from .resources import resource


def directory(actor,data):
    return service.directory(actor,data["page"])


def bookings(actor,data):
    return service.list_owned(actor,data["page"])


urlpatterns=[
    path("booking-targets",resource({"GET":(directory,200)})),
    path("bookings",resource({"GET":(bookings,200),"POST":(service.create,201)})),
    path("bookings/<uuid:resource_id>",resource({"PATCH":(service.decide,200)},"appointment_id")),
]
