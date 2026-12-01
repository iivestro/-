from django.urls import path
from .views import health, create_booking, decide_booking

urlpatterns = [
    path("health", health),
    path("v1/bookings", create_booking),
    path("v1/bookings/decision", decide_booking),
]
