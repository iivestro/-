from django.conf import settings
from .openapi import schema_view
from .home_admin import ProviderAdmin, Renew
from .home_files import HomeFiles
from . import directory
from .admin_metrics import AdminMetrics, AdminTrends, dashboard
from .schedule_portal import schedule
from . import representative_registration
from .push import Devices
from .account_access import AccountAccess
from .appointments import Bookings, Decide, ManagedClinics, Schedules
from .professional_overview import ProfessionalProfile, CenterOverview
from django.urls import path
from .http import health, ready
from . import admin_accounts_portal, admin_bookings, care, clinical_portal, operations, portal_pages, portal_registration, portrait_portal
from .integrity_api import PlayChallenge, PlayProof
from .views import ClinicalRecords, Download, PatientHistory, PatientRecords, Register, Session

from . import visit_portal

from .legal_public import legal_document
from .privacy_requests import RegistrationPolicies, DeletionRequest, PublicLegalDocument

from . import doctor_creation
from . import compliance, doctor_talk, doctor_talk_admin, erasure_status, governance_cases
from . import central_accounts, licenses, complaints, manual_credentials, provider_archive
from . import ambulance
urlpatterns = [
    path("portal/admin/hospitals", ambulance.console, name="portal-hospitals"),
    path("v2/ambulance/hospitals", ambulance.Hospitals.as_view()),
    path("v2/ambulance/requests", ambulance.Requests.as_view()),
    path("v2/ambulance/requests/<uuid:pk>/decision", ambulance.Decision.as_view()),
    path("portal/admin/complaints", complaints.console, name="portal-complaints"),
    path("portal/admin/complaints/<int:pk>/image", complaints.attachment, name="complaint-image"),
    path("portal/admin/accounts/<uuid:account_id>/office-approval", manual_credentials.approve, name="office-approval"),
    path("v2/complaints", complaints.Complaints.as_view()),
    path("portal/admin/licenses", licenses.console, name="licenses"),
    path("portal/admin/licenses/files/<int:pk>", licenses.download, name="license-file"),
    path("portal/admin/providers/<uuid:account_id>/archive", provider_archive.archive, name="provider-archive"),
    path("portal/admin/managers", central_accounts.identities, name="managers"),
    path("portal/admin/managers/<uuid:pk>", central_accounts.identities, name="manager"),
    path("portal/admin/talk-accounts", central_accounts.identities, {"talk": True}, name="talk-create"),
    path("portal/admin/talk-accounts/<uuid:pk>", central_accounts.identities, {"talk": True}, name="talk-account"),
    path("portal/admin/talk-to-doctor", doctor_talk_admin.console, name="portal-doctor-talk"),
    path("v2/talk-to-doctor", doctor_talk.Status.as_view()),
    path("v2/talk-to-doctor/availability", doctor_talk.Availability.as_view()),
    path("v2/talk-to-doctor/rooms", doctor_talk.Start.as_view()),
    path("v2/talk-to-doctor/rooms/<uuid:pk>", doctor_talk.Room.as_view()),
    path("v2/talk-to-doctor/rooms/<uuid:pk>/messages", doctor_talk.Messages.as_view()),
    path("v2/talk-to-doctor/rooms/<uuid:pk>/images/<int:message>", doctor_talk.ImageDownload.as_view()),
    path("legal/delete", erasure_status.deletion_page, name="legal-delete"),
    path("portal/admin/compliance", compliance.console, name="portal-compliance"),
    path("portal/admin/compliance/cases", governance_cases.cases, name="portal-governance-cases"),
    path("v2/legal/registration", RegistrationPolicies.as_view()),
    path("v2/legal/document/<str:kind>", PublicLegalDocument.as_view()),
    path("v2/account/deletion-request", DeletionRequest.as_view()),
    path("legal/privacy", legal_document, {"kind": "privacy"}, name="legal-privacy"),
    path("legal/terms", legal_document, {"kind": "terms"}, name="legal-terms"),
    path("legal/support", legal_document, {"kind": "support"}, name="legal-support"),
    path("", portal_pages.start, name="portal-start"),
    path("index.html", portal_pages.start, name="portal-index"),
    path("portal/login", portal_pages.portal, name="portal-login"),
    path("portal/activate", admin_accounts_portal.activate, name="portal-activate"),
    path("portal/register/<str:kind>", portal_registration.register, name="portal-register"),
    path("portal/representative-verify", portal_registration.verify_representative, name="portal-representative-verify"),
    path("portal/clinic-schedules", schedule, name="portal-clinic-schedules"),
    path("portal/clinic-schedules/<uuid:clinic_id>", schedule, name="portal-clinic-schedule"),
    path("portal/<str:item>", portal_pages.portal, name="portal-section"),
    path("portal/home-files/<int:pk>", clinical_portal.visit_files, name="portal-home-files"),
    path("portal/charts/<uuid:patient_id>", clinical_portal.patient_chart, name="portal-patient-chart"),
    *[path(alias, portal_pages.portal, {"alias": alias}) for alias in portal_pages.ALIASES],
    path("portal/admin/bookings", admin_bookings.bookings_page, name="portal-admin-bookings"),
    path("portal/admin/metrics", dashboard, name="portal-admin-metrics"),
    path("portal/admin/create-doctor", doctor_creation.create_doctor, name="portal-create-doctor"),
    path("portal/admin/accounts", admin_accounts_portal.accounts, name="portal-accounts"),
    path("portal/admin/account-profile/<uuid:account_id>", admin_accounts_portal.account_profile,
         name="portal-account-profile"),
    path("portal/admin/center-profile/<uuid:account_id>", admin_accounts_portal.center_profile,
         name="portal-center-profile"),
    path("portal/admin/clinic-profile/<uuid:account_id>", admin_accounts_portal.clinic_profile,
         name="portal-clinic-profile"),
    path("portal/admin/patient-phone/<uuid:account_id>", admin_accounts_portal.patient_phone, name="portal-patient-phone"),
    path("portal/admin/account-access/<uuid:account_id>", admin_accounts_portal.access, name="portal-account-access"),
    path("portal/admin/membership/<uuid:account_id>", admin_accounts_portal.membership, name="portal-membership"),
    path("admin-doctor-photos.html", portrait_portal.doctor_portraits, name="doctor-portrait-admin"),
    path("portal-assets/<str:name>", portrait_portal.asset, name="portrait-asset"),
    path("doctor-portraits/<uuid:pk>", portrait_portal.portrait, name="doctor-portrait"),
    path("center-portraits/<uuid:pk>", portrait_portal.center_portrait, name="center-portrait"),
    path("home-services.html", visit_portal.home_services, name="portal-original-home-services"),
    path("home-provider.html", visit_portal.home_provider, name="portal-original-home-provider"),
    path("representatives.html", visit_portal.representative_login, name="portal-original-representative-login"),
    path("representative.html", visit_portal.representative_workspace, name="portal-original-representative-workspace"),
    path("admin-representatives.html", visit_portal.representative_admin, name="portal-original-representative-admin"),
    path("home-admin.html", visit_portal.home_admin, name="portal-original-home-admin"),
    path("notifications.html", visit_portal.notifications, name="portal-original-notifications"),
    *[path(asset, visit_portal.notification_asset, {"name": name}) for asset, name in (
        ("manifest.webmanifest", "manifest.webmanifest"), ("push-worker.js", "push-worker.js"),
        ("app-icons/balsam-192.png", "balsam-192.png"), ("app-icons/balsam-512.png", "balsam-512.png"),
    )],
    path("visit-services.html", visit_portal.visit_services, name="portal-visit-services"),
    path("visit-assets/<str:name>", visit_portal.visit_asset),
    path("openapi.json", schema_view),
    path("v2/admin/bookings", admin_bookings.AdminBookings.as_view()),
    path("v2/admin/home/providers", ProviderAdmin.as_view(http_method_names=["get", "post"])),
    path("v2/admin/home/providers/<uuid:pk>", ProviderAdmin.as_view(http_method_names=["patch"])),
    path("v2/admin/home/providers/<uuid:pk>/renew", Renew.as_view()),
    path("v2/catalog/<str:kind>", directory.Catalog.as_view()),
    path("v2/admin/representatives", directory.RepresentativeDirectory.as_view()),
    path("v2/admin/representatives/<uuid:pk>/renew", directory.RepresentativeRenewal.as_view()),
    path("v2/admin/representatives/<uuid:pk>/status", directory.RepresentativeStatus.as_view()),
    path("v2/home/requests/<int:pk>/files", HomeFiles.as_view()),
    path("v2/home/requests/<int:pk>/files/<uuid:document>", HomeFiles.as_view(http_method_names=["get"])),
    path("v2/home/requests/<int:pk>/decision", care.HomeDecision.as_view()),
    path("v2/clinical/patients/<uuid:patient_id>/records", ClinicalRecords.as_view()),
    path("v2/clinical/patients/<uuid:patient_id>/records/<uuid:pk>", Download.as_view()),
    path("v2/providers/nearby", directory.Nearby.as_view()),
    path("v2/admin/locations", directory.Locations.as_view(http_method_names=["get"])),
    path("v2/admin/locations/<uuid:pk>", directory.Locations.as_view(http_method_names=["put"])),
    path("v2/profile/phone", directory.Phones.as_view(http_method_names=["get"])),
    path("v2/admin/profiles/<uuid:pk>/phone", directory.Phones.as_view()),
    path("v2/bookings/reminders", directory.Reminders.as_view()),
    path("v2/notifications/devices", Devices.as_view()),
    path("v2/clinics/managed", ManagedClinics.as_view()),
    path("v2/clinics/profile", ProfessionalProfile.as_view()),
    path("v2/clinics/center-overview", CenterOverview.as_view()),
    path("v2/clinics/<uuid:pk>/schedule", Schedules.as_view()),
    path("v2/bookings", Bookings.as_view()),
    path("v2/bookings/decision", Decide.as_view()),
    path("health", health),
    path("ready", ready),
    path("v2/session", Session.as_view()),
    path("v2/integrity/play/challenge", PlayChallenge.as_view()),
    path("v2/integrity/play/verify", PlayProof.as_view()),
    path("v2/patients", Register.as_view()),
    path("v2/medical/history", PatientHistory.as_view()),
    path("v2/medical/records", PatientRecords.as_view()),
    path("v2/medical/records/<uuid:pk>", Download.as_view()),

    path("v2/representatives/register", representative_registration.RepresentativeRegistration.as_view()),
    path("v2/representatives/verify", representative_registration.VerifyRepresentative.as_view()),
    path("v2/representatives/slots", care.Slots.as_view()),
    path("v2/representatives/visits", care.Visits.as_view(http_method_names=["get", "post"])),
    path("v2/representatives/visits/<int:pk>", care.Visits.as_view(http_method_names=["patch"])),
    path("v2/home/providers", care.Providers.as_view()),
    path("v2/home/requests", care.Home.as_view(http_method_names=["get", "post"])),
    path("v2/home/requests/<int:pk>", care.Home.as_view(http_method_names=["patch"])),
    path("v2/offers", care.Offers.as_view()),
    path("v2/support", care.Tickets.as_view(http_method_names=["get", "post"])),
    path("v2/support/<int:pk>", care.Tickets.as_view(http_method_names=["patch"])),

    path("v2/admin/accounts/<uuid:pk>/access", AccountAccess.as_view()),
    path("v2/admin/metrics", AdminMetrics.as_view()),
    path("v2/admin/metrics/trends", AdminTrends.as_view()),
    path("v2/admin/accounts", operations.CreateProfessional.as_view()),
    path("v2/admin/invitations", operations.Invite.as_view()),
    path("v2/activate", operations.Activate.as_view()),
    path("v2/admin/subscriptions/<uuid:pk>", operations.Subscriptions.as_view()),
    path("v2/notifications", operations.Inbox.as_view(http_method_names=["get"])),
    path("v2/notifications/<int:pk>/read", operations.Inbox.as_view(http_method_names=["put"])),
    path("v2/queue/candidates", operations.QueueCandidates.as_view()),
    path("v2/queue", operations.Queue.as_view(http_method_names=["get"])),
    path("v2/queue/checkin/<uuid:pk>", operations.Queue.as_view(http_method_names=["post"])),
    path("v2/queue/<int:pk>", operations.Queue.as_view(http_method_names=["patch"])),
]


if settings.HADER_STAGE_PORTALS:
    from .stage_views import portal
    urlpatterns += [path("stage/<str:name>", portal)]
