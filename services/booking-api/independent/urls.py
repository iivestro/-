from django.urls import path
from . import views

urlpatterns = [
    path("v1/auth/csrf", views.csrf),
    path("v1/auth/login", views.sign_in),
    path("v1/auth/logout", views.sign_out),
    path("v1/auth/session", views.session),
    path("v1/private/reports", views.report_list),
    path("v1/private/reports/<uuid:report_id>", views.report_download),
]
