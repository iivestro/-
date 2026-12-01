from django.urls import path
from ..domains import home as service
from .resources import resource

urlpatterns=[
    path("home-providers",resource({"GET":(service.provider_directory,200)})),
    path("home-requests",resource({"GET":(service.home_list,200),"POST":(service.home_create,201)})),
    path("home-requests/<uuid:resource_id>",resource({"PATCH":(service.home_decide,200)},"id")),
]
