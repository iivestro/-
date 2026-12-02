from .appointments import Bookings, Decide
from django.urls import path
from booking.views import health
from .views import Download, PatientHistory, PatientRecords, Register, Session

urlpatterns = [
    path("v2/bookings", Bookings.as_view()),
    path("v2/bookings/decision", Decide.as_view()),
    path("health", health),
    path("v2/session", Session.as_view()),
    path("v2/patients", Register.as_view()),
    path("v2/medical/history", PatientHistory.as_view()),
    path("v2/medical/records", PatientRecords.as_view()),
    path("v2/medical/records/<uuid:pk>", Download.as_view()),
]
