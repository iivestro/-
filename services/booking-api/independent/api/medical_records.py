from django.urls import path
from .. import views

urlpatterns=[
    path("medical/reports",views.report_list),
    path("medical/reports/<uuid:report_id>",views.report_download),
]
