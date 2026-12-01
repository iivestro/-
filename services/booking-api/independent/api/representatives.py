from django.urls import path
from ..domains import representatives as service
from .resources import resource

urlpatterns=[
    path("representative-slots",resource({"GET":(service.rep_directory,200),"POST":(service.rep_slot,201)})),
    path("representative-visits",resource({"GET":(service.rep_list,200),"POST":(service.rep_book,201)})),
    path("representative-visits/<uuid:resource_id>",resource({"PATCH":(service.rep_decide,200)},"id")),
]
