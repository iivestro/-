from django.urls import path
from .views import (
    health,
    create_booking,
    decide_booking,
    visit_service,
    home_service_directory,
    representative_service,
    patient_history,
    patient_records,
    emergency_service,
    patient_home_service,
    provider_home_service,
    read_schedules,
    read_appointments,
    administrative_service,
)

urlpatterns = [
    path("v1/admin/actions", administrative_service),
    path("v1/read/schedules", read_schedules),
    path("v1/read/appointments", read_appointments),
    path("health", health),
    path("v1/bookings", create_booking),
    path("v1/bookings/decision", decide_booking),
    path("v1/visit-services", visit_service),
    path("v1/home-services/directory", home_service_directory),
    path("v1/representatives", representative_service),
    path("v1/medical/history", patient_history),
    path("v1/medical/records", patient_records),
    path("v1/emergency/doctor", emergency_service),
    path("v1/home-services/patient", patient_home_service),
    path("v1/home-services/provider", provider_home_service),
]
