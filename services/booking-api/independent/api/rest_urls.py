from django.urls import include,path

urlpatterns=[
    path("",include("independent.api.authentication")),
    path("",include("independent.api.bookings")),
    path("",include("independent.api.representatives")),
    path("",include("independent.api.home_care")),
    path("",include("independent.api.emergency")),
    path("",include("independent.api.administration")),
    path("",include("independent.api.medical_records")),
]
