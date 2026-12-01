from django.urls import path
from ..domains import emergency as service
from .resources import resource

urlpatterns=[
    path("emergency-chats",resource({"GET":(service.chat_list,200),"POST":(service.chat_create,200)})),
    path("emergency-chats/<uuid:resource_id>",resource({"PATCH":(service.chat_claim,200),"DELETE":(service.chat_close,200)},"id")),
    path("emergency-chats/<uuid:resource_id>/messages",resource({"GET":(service.chat_read,200),"POST":(service.chat_send,201)},"id")),
]
