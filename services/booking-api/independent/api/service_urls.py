"""Explicit route-to-operation binding; callers cannot choose a different operation."""
from django.urls import path
from django.views.decorators.http import require_POST
from ..booking_views import handle
from ..operations import OPERATIONS


def endpoint(action):
    operation = OPERATIONS[action]

    @require_POST
    def view(request):
        return handle(request, operation)

    return view


urlpatterns = [
    path("representatives/slots/create", endpoint("rep_slot"), name="rep_slot"),
    path("representatives/slots/list", endpoint("rep_directory"), name="rep_directory"),
    path("representatives/visits/create", endpoint("rep_book"), name="rep_book"),
    path("representatives/visits/list", endpoint("rep_list"), name="rep_list"),
    path("representatives/visits/decision", endpoint("rep_decide"), name="rep_decide"),
    path("home-services/directory", endpoint("home_directory"), name="home_directory"),
    path("home-services/requests/create", endpoint("home_create"), name="home_create"),
    path("home-services/requests/list", endpoint("home_list"), name="home_list"),
    path("home-services/requests/decision", endpoint("home_decide"), name="home_decide"),
    path("emergency/chats/create", endpoint("chat_create"), name="chat_create"),
    path("emergency/chats/list", endpoint("chat_list"), name="chat_list"),
    path("emergency/chats/claim", endpoint("chat_claim"), name="chat_claim"),
    path("emergency/messages/send", endpoint("chat_send"), name="chat_send"),
    path("emergency/messages/list", endpoint("chat_read"), name="chat_read"),
    path("emergency/chats/close", endpoint("chat_close"), name="chat_close"),
    path("admin/accounts/list", endpoint("admin_list"), name="admin_list"),
    path("admin/accounts/approval", endpoint("admin_approve"), name="admin_approve"),
]
