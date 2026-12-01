from django.urls import path
from .views import health, create_booking, decide_booking, visit_service, home_service_directory

urlpatterns = [
    path("health", health),
    path("v1/bookings", create_booking),
    path("v1/bookings/decision", decide_booking),
    path("v1/visit-services", visit_service),
    path("v1/home-services/directory", home_service_directory),
]
