from django.urls import path
from ..domains import administration as service
from .resources import resource

urlpatterns=[
    path("admin/accounts",resource({"GET":(service.admin_list,200)})),
    path("admin/accounts/<uuid:resource_id>",resource({"PATCH":(service.admin_approve,200)},"id")),
]
