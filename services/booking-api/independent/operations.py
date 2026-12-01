"""Compatibility dispatcher; each operation lives in its own domain module."""
from .domains.common import fields
from .domains.representatives import rep_slot, rep_directory, rep_book, rep_list, rep_decide
from .domains.home import provider_directory, home_create, home_list, home_decide
from .domains.emergency import chat_create, chat_list, chat_claim, chat_send, chat_read, chat_close
from .domains.administration import admin_list, admin_approve

OPERATIONS={
    "rep_slot":rep_slot,"rep_directory":rep_directory,"rep_book":rep_book,"rep_list":rep_list,"rep_decide":rep_decide,
    "home_directory":provider_directory,"home_create":home_create,"home_list":home_list,"home_decide":home_decide,
    "chat_create":chat_create,"chat_list":chat_list,"chat_claim":chat_claim,"chat_send":chat_send,"chat_read":chat_read,"chat_close":chat_close,
    "admin_list":admin_list,"admin_approve":admin_approve,
}


def dispatch(account,data):
    fields(data,"action","data")
    action,payload=data["action"],data["data"]
    if not isinstance(action,str) or action not in OPERATIONS or not isinstance(payload,dict):
        raise ValueError("invalid operation")
    return OPERATIONS[action](account,payload)
