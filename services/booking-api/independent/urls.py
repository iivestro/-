from django.urls import include, path
from . import views, booking_views, portal_views, operation_views

urlpatterns = [
    path("api/v1/", include("independent.api.rest_urls")),
    path("v1/services", operation_views.service),  # Compatibility during migration
    path("v1/", include("independent.api.service_urls")),
    path("", portal_views.portal),
    path("local-assets/<str:name>", portal_views.asset),
    path("v1/bookings/directory", portal_views.directory),
    path("v1/bookings", booking_views.create),
    path("v1/bookings/decision", booking_views.decide),
    path("v1/bookings/list", booking_views.list_owned),
    path("v1/auth/csrf", views.csrf),
    path("v1/auth/login", views.sign_in),
    path("v1/auth/logout", views.sign_out),
    path("v1/auth/session", views.session),
    path("v1/private/reports", views.report_list),
    path("v1/private/reports/<uuid:report_id>", views.report_download),
]
