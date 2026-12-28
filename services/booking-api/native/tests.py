from secrets import token_urlsafe
from .test_documents_fixture import sample_pdf
import uuid
from django.conf import settings
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client, TestCase, TransactionTestCase
from .models import Account
from .views import storage

_FIXTURE_CREDENTIAL_1 = "FixtureA1!" + token_urlsafe(24)
_FIXTURE_CREDENTIAL_2 = "FixtureA1!" + token_urlsafe(24)
_FIXTURE_CREDENTIAL_3 = "FixtureA1!" + token_urlsafe(24)


class NativeIntegrationTests(TestCase):
    def setUp(self):
        cache.clear()
        self.browser = Client(enforce_csrf_checks=True)
        self.password = _FIXTURE_CREDENTIAL_1
        self.registration = {"phone": "07700000001", "password": self.password,
                             "age": 24, "full_name": "Synthetic Patient", "governorate": "Najaf"}
        self.csrf = self.browser.get("/v2/session").json()["csrfToken"]

    def post(self, url, body):
        return self.browser.post(url, body, content_type="application/json", HTTP_X_CSRFTOKEN=self.csrf)

    def sign_in(self):
        self.assertEqual(self.post("/v2/patients", self.registration).status_code, 201)
        response = self.post("/v2/session", {"identifier": "+9647700000001", "password": self.password})
        self.assertEqual(response.status_code, 200)
        self.csrf = response.json()["csrfToken"]
        return Account.objects.get(username="+9647700000001")

    def test_session_csrf_logout_and_duplicate(self):
        self.assertEqual(self.browser.post("/v2/patients", self.registration,
                         content_type="application/json").status_code, 403)
        self.registration["role"] = "admin"
        user = self.sign_in()
        self.assertEqual(user.role, "patient")
        self.assertNotEqual(user.password, self.password)
        self.assertEqual(self.post("/v2/patients", self.registration).status_code, 400)
        self.assertEqual(self.browser.delete("/v2/session", HTTP_X_CSRFTOKEN=self.csrf).status_code, 204)
        self.assertEqual(self.browser.get("/v2/medical/history").status_code, 403)

    def test_registered_patient_requires_phone_even_with_unique_name(self):
        self.assertEqual(self.post("/v2/patients", self.registration).status_code, 201)
        payload = {"identifier": "  Synthetic   Patient  ", "password": self.password}
        self.assertEqual(self.post("/v2/session", payload).status_code, 403)
        self.assertIsNone(self.browser.get("/v2/session").json()["account"])
        Account.objects.create_user("+9647700000002", role="patient",
                                    full_name="Synthetic Patient", password=self.password)
        self.assertEqual(self.post("/v2/session", payload).status_code, 403)
        response = self.post("/v2/session", {"identifier": "07700000001", "password": self.password})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["role"], "patient")
        self.assertEqual(response.json()["account"]["full_name"], self.registration["full_name"])
        self.assertNotIn("login_email", response.json())
        self.assertNotIn("password", response.json()["account"])
        self.csrf = response.json()["csrfToken"]
        self.assertEqual(self.browser.delete("/v2/session", HTTP_X_CSRFTOKEN=self.csrf).status_code, 204)

    def test_history_owner_and_provider(self):
        self.sign_in()
        response = self.browser.put("/v2/medical/history", {"chronic_conditions": "synthetic",
            "current_complaints": ""}, content_type="application/json", HTTP_X_CSRFTOKEN=self.csrf)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.browser.get("/v2/medical/history").json()["data"]["chronic_conditions"], "synthetic")
        other = Account.objects.create_user("other")
        self.client.force_login(other)
        self.assertIsNone(self.client.get("/v2/medical/history").json()["data"])
        other.role = "doctor"
        other.save()
        self.assertEqual(self.client.get("/v2/medical/history").status_code, 403)

    def test_owned_private_object(self):
        self.sign_in()
        # Exercise the path above boto3's previous default multipart threshold.
        document = sample_pdf(padding=9 * 1024**2)
        response = self.browser.post("/v2/medical/records", {"title": "synthetic",
            "file": SimpleUploadedFile("report.pdf", document)}, HTTP_X_CSRFTOKEN=self.csrf)
        self.assertEqual(response.status_code, 201)
        pk = response.json()["id"]
        key = f"{Account.objects.get(username='+9647700000001').pk}/{pk}"
        self.addCleanup(storage().delete_object, Bucket=settings.S3_BUCKET, Key=key)
        url = "/v2/medical/records/" + pk
        self.assertEqual(self.browser.get("/v2/medical/records").json()["results"][0]["id"], pk)
        download = self.browser.get(url)
        self.assertEqual(int(download["Content-Length"]), len(document))
        self.assertEqual(b"".join(download.streaming_content), document)
        self.client.force_login(Account.objects.create_user(str(uuid.uuid4())))
        self.assertEqual(self.client.get(url).status_code, 404)
        self.assertEqual(self.client.get("/v2/medical/records").json()["results"], [])
        self.assertEqual(self.browser.delete("/v2/session", HTTP_X_CSRFTOKEN=self.csrf).status_code, 204)
        self.assertEqual(self.browser.get(url).status_code, 403)

    def test_shared_login_throttle(self):
        identifier = uuid.uuid4().hex
        for _ in range(10):
            response = self.post("/v2/session", {"identifier": identifier, "password": _FIXTURE_CREDENTIAL_2})
            self.assertEqual(response.status_code, 403)
        self.assertEqual(self.post("/v2/session", {"identifier": identifier, "password": _FIXTURE_CREDENTIAL_2}).status_code, 429)
        self.assertEqual(self.post("/v2/session", {"identifier": uuid.uuid4().hex, "password": _FIXTURE_CREDENTIAL_2}).status_code, 403)

    def test_booking_capacity_ownership_and_transition(self):
        from django.utils import timezone
        from booking.contracts import BAGHDAD
        from .models import Clinic
        self.sign_in()
        doctor = Account.objects.create_user("clinician", role="doctor")
        Clinic.objects.create(doctor=doctor, daily_limit=1)
        payload = {"kind": "doctor", "doctor_id": str(doctor.pk),
                   "requested_date": timezone.localdate(timezone=BAGHDAD).isoformat()}
        self.assertEqual(self.post("/v2/bookings", payload).status_code, 409)
        self.client.force_login(doctor)
        schedule = {"daily_limit": 1, "shifts": [{"weekday": timezone.localdate(timezone=BAGHDAD).isoweekday() % 7,
                                                   "starts": "00:00", "ends": "23:59"}]}
        self.assertEqual(self.client.put(f"/v2/clinics/{doctor.pk}/schedule", schedule, "application/json").status_code, 204)
        row = self.post("/v2/bookings", payload)
        self.assertEqual(row.status_code, 201)
        self.assertEqual(self.post("/v2/bookings", payload).status_code, 409)
        decision = {"kind": "doctor", "action": "reject", "appointment_id": row.json()["id"],
                    "rejection_reason": "synthetic"}
        self.client.force_login(Account.objects.create_user("other-doctor", role="doctor"))
        self.assertEqual(self.client.post("/v2/bookings/decision", decision, "application/json").status_code, 404)
        self.client.force_login(doctor)
        self.assertEqual(self.client.post("/v2/bookings/decision", decision, "application/json").status_code, 200)
        self.assertEqual(self.client.post("/v2/bookings/decision", decision, "application/json").status_code, 409)
        self.assertEqual(self.post("/v2/bookings", payload).status_code, 201)


class CareIntegrationTests(TestCase):
    def setUp(self):
        cache.clear()
        self.patient = Account.objects.create_user("patient")
        self.admin = Account.objects.create_user("operator", role="admin")

    def call(self, user, method, path, data=None):
        self.client.force_login(user)
        return getattr(self.client, method)("/v2/" + path, data or {}, content_type="application/json")

    def test_representative_visit(self):
        doctor = Account.objects.create_user("d", role="doctor")
        from .models import RepresentativeProfile
        rep = Account.objects.create_user("r", role="representative", full_name="Representative",
                                          age=23, governorate="Najaf")
        RepresentativeProfile.objects.create(account=rep, employer_name="Synthetic firm",
                                            employer_type="company", status="approved")
        root = "representatives/"
        slot = self.call(doctor, "post", root + "slots", {"starts": "09:00", "ends": "12:00", "capacity": 3})
        self.assertEqual(slot.status_code, 201)
        book = {"slot": slot.json()["id"]}
        visit = self.call(rep, "post", root + "visits", book)
        self.assertEqual(visit.status_code, 201)
        self.assertEqual(self.call(rep, "post", root + "visits", book).status_code, 409)
        decision = {"status": "approved", "entry_time": "10:00"}
        url = root + "visits/" + str(visit.json()["id"])
        unrelated = Account.objects.create_user("unrelated-clinician", role="doctor")
        self.assertEqual(self.call(unrelated, "patch", url, decision).status_code, 404)
        self.assertEqual(self.call(unrelated, "get", root + "visits").json()["results"], [])
        doctor_visit = self.call(doctor, "get", root + "visits").json()["results"][0]
        self.assertEqual((doctor_visit["representative_name"], doctor_visit["representative_age"],
                          doctor_visit["employer_name"], doctor_visit["capacity"]),
                         ("Representative", 23, "Synthetic firm", 3))
        self.assertNotIn("employer_name", self.call(rep, "get", root + "visits").json()["results"][0])
        self.assertEqual(self.call(doctor, "patch", url, decision).status_code, 204)
        self.assertEqual(self.call(rep, "get", root + "visits").json()["results"][0]["entry_time"], "10:00:00")

    def test_home_lab_delivery(self):
        from datetime import timedelta
        from django.utils import timezone
        from .models import HomeProvider
        lab = Account.objects.create_user("lab", role="home_service_provider")
        HomeProvider.objects.create(account=lab, kind="lab", services=["fixture test"])
        self.assertEqual(len(self.call(self.patient, "get", "home/providers").json()["results"]), 1)
        row = self.call(self.patient, "post", "home/requests", {"provider": str(lab.pk),
                        "description": "sample", "latitude": 32, "longitude": 44,
                        "address": "Synthetic street",
                        "contact_phone": "07700000001",
                        "selected_services": ["fixture test"]})
        self.assertEqual(row.status_code, 201)
        url = "home/requests/" + str(row.json()["id"])
        self.assertEqual(self.call(lab, "patch", url, {"status": "accepted",
                         "arrival": (timezone.now() + timedelta(days=2)).isoformat()}).status_code, 204)
        self.assertEqual(self.call(lab, "patch", url, {"status": "completed"}).status_code, 409)
        for state in ("en_route", "arrived", "completed"):
            self.assertEqual(self.call(lab, "patch", url, {"status": state}).status_code, 204)
        self.assertEqual(self.call(lab, "patch", url, {"status": "results_ready"}).status_code, 400)
        self.assertEqual(self.call(lab, "patch", url, {
            "status": "results_ready", "result": "fixture"}).status_code, 204)
        self.assertEqual(self.call(self.patient, "get", "home/requests").json()["results"][0]["result"], "fixture")

    def test_retired_emergency_operations_do_not_create_messages(self):
        from django.db import connection
        self.assertEqual(self.call(self.patient, "post", "emergency/chats").status_code, 404)
        tables = connection.introspection.table_names()
        for table in ("native_emergencychat", "native_chatmessage", "native_chatimage"):
            self.assertNotIn(table, tables)

    def test_offers_and_support(self):
        offer = {"audience": "doctor", "body": "sample"}
        self.assertEqual(self.call(self.patient, "post", "offers", offer).status_code, 403)
        self.assertEqual(self.call(self.admin, "post", "offers", offer).status_code, 201)
        self.assertEqual(self.call(self.patient, "get", "offers").json()["results"][0]["body"], "sample")
        ticket = self.call(self.patient, "post", "support", {"subject": "help", "body": "sample"})
        url = "support/" + str(ticket.json()["id"])
        self.assertEqual(self.call(self.admin, "patch", url, {"body": "reply"}).status_code, 204)
        self.assertEqual(self.call(self.patient, "get", "support").json()["results"][0]["reply"], "reply")

    def test_invitation_verification_subscription_and_notifications(self):
        from django.core import mail
        invitation = {"email": "doctor@example.invalid", "role": "doctor", "full_name": "Fixture Doctor",
                      "governorate": "Najaf", "daily_limit": 5}
        with self.captureOnCommitCallbacks(execute=True):
            issued = self.call(self.admin, "post", "admin/invitations", invitation)
        self.assertEqual(issued.status_code, 201)
        doctor = Account.objects.get(pk=issued.json()["id"])
        self.assertFalse(doctor.is_active)
        self.assertEqual(mail.outbox[-1].to, [invitation["email"]])
        activation = {"account_id": str(doctor.pk), "token": mail.outbox[-1].body.split()[-1].rstrip("."),
                      "password": _FIXTURE_CREDENTIAL_3}
        self.assertEqual(self.client.post("/v2/activate", activation, "application/json").status_code, 204)
        self.assertEqual(self.client.post("/v2/activate", activation, "application/json").status_code, 400)
        dates = {"starts": "2000-01-01", "ends": "2001-01-01"}
        self.assertEqual(self.call(self.admin, "put", "admin/subscriptions/" + str(doctor.pk), dates).status_code, 204)
        doctor.refresh_from_db()
        self.assertEqual(self.call(doctor, "get", "bookings").status_code, 403)
        self.call(self.admin, "post", "offers", {"body": "new offer", "audience": "center"})
        self.assertEqual(self.call(self.patient, "get", "notifications").json()["results"][0]["body"], "new offer")

    def test_queue_and_patient_notice(self):
        from django.utils.timezone import localdate
        from .models import Appointment, Clinic
        doctor = Account.objects.create_user("queue-doctor", role="doctor")
        clinic = Clinic.objects.create(doctor=doctor, daily_limit=3)
        booking = Appointment.objects.create(patient=self.patient, clinic=clinic,
                    requested_date=localdate(), status="confirmed")
        other_doctor = Account.objects.create_user("other-queue-doctor", role="doctor")
        self.assertEqual(self.call(other_doctor, "get", "queue/candidates").json()["results"], [])
        self.assertEqual(self.call(self.patient, "get", "queue/candidates").status_code, 403)
        candidates = self.call(doctor, "get", "queue/candidates").json()["results"]
        self.assertEqual([row["id"] for row in candidates], [str(booking.pk)])
        url = "queue/checkin/" + str(booking.pk)
        issued = self.call(doctor, "post", url)
        self.assertEqual(self.call(doctor, "get", "queue/candidates").json()["results"], [])
        self.assertEqual(issued.status_code, 201)
        retry = self.call(doctor, "post", url)
        self.assertEqual(retry.status_code, 200)
        self.assertEqual(retry.json(), issued.json())
        self.assertEqual(self.call(other_doctor, "post", url).status_code, 404)
        self.assertEqual(self.call(self.patient, "post", url).status_code, 403)
        self.assertEqual(self.call(self.patient, "get", "queue").json()["results"][0]["number"], 1)
        queue_url = "queue/" + str(issued.json()["id"])
        self.assertEqual(self.call(doctor, "patch", queue_url, {"status": "completed"}).status_code, 409)
        self.assertEqual(self.call(doctor, "patch", "queue/" + str(issued.json()["id"]),
                                  {"status": "called"}).status_code, 204)
        self.assertEqual(self.call(self.patient, "get", "notifications").json()["results"][0]["body"], "حان دورك")
        booking.refresh_from_db()
        self.assertEqual(booking.status, "confirmed")
        self.assertEqual(self.call(doctor, "get", "bookings").json()["results"][0]["queue_status"], "called")
        self.assertEqual(self.call(other_doctor, "patch", queue_url, {"status": "completed"}).status_code, 404)
        self.assertEqual(self.call(self.patient, "patch", queue_url, {"status": "completed"}).status_code, 403)
        self.assertEqual(self.call(doctor, "patch", queue_url, {"status": "completed"}).status_code, 204)
        booking.refresh_from_db()
        self.assertEqual(booking.status, "completed")
        for account in (self.patient, doctor):
            row = self.call(account, "get", "bookings").json()["results"][0]
            self.assertEqual(row["status"], "completed")
            self.assertEqual(row["queue_status"], "completed")
        self.assertEqual(self.call(self.patient, "get", "queue").json()["results"][0]["status"], "completed")
        self.assertEqual(self.call(doctor, "patch", queue_url, {"status": "completed"}).status_code, 409)
        self.assertEqual(self.call(doctor, "post", url).status_code, 404)

    def test_center_queue_completion_and_direct_completion_stay_in_sync(self):
        from django.utils import timezone
        from .models import Appointment, Clinic, QueueEntry
        center = Account.objects.create_user("queue-center", role="medical_center")
        doctor = Account.objects.create_user("queue-center-doctor", role="center_doctor")
        clinic = Clinic.objects.create(doctor=doctor, center=center, daily_limit=3)
        day = timezone.localdate()
        for number, actor in enumerate((doctor, center), 1):
            booking = Appointment.objects.create(
                patient=self.patient, clinic=clinic, requested_date=day,
                status="confirmed", appointment_at=timezone.now())
            entry = QueueEntry.objects.create(appointment=booking, clinic=clinic, day=day, number=number)
            self.assertEqual(self.call(center, "patch", f"queue/{entry.pk}", {"status": "called"}).status_code, 403)
            self.assertEqual(self.call(doctor, "patch", f"queue/{entry.pk}", {"status": "called"}).status_code, 204)
            if actor == doctor:
                self.assertEqual(self.call(center, "patch", f"queue/{entry.pk}", {"status": "completed"}).status_code, 403)
                result = self.call(doctor, "patch", f"queue/{entry.pk}", {"status": "completed"})
                self.assertEqual(result.status_code, 204)
            else:
                result = self.call(doctor, "post", "bookings/decision", {
                    "appointment_id": str(booking.pk), "kind": "center", "action": "complete"})
                self.assertEqual(result.status_code, 200)
            booking.refresh_from_db()
            entry.refresh_from_db()
            self.assertEqual((booking.status, entry.status), ("completed", "completed"))


class BookingQueryProjectionTests(TestCase):
    def test_booking_response_does_not_fetch_deferred_profile_fields(self):
        from django.utils.timezone import localdate
        from .appointments import BookingData, booking_payload_rows
        from .models import Clinic, Appointment
        patient = Account.objects.create_user("projection-patient", full_name="Synthetic Patient")
        doctor = Account.objects.create_user("projection-doctor", role="center_doctor", full_name="Synthetic Doctor")
        center = Account.objects.create_user("projection-center", role="medical_center")
        clinic = Clinic.objects.create(doctor=doctor, center=center, daily_limit=5, bio="Unused profile text")
        booking = Appointment.objects.create(clinic=clinic, patient=patient, requested_date=localdate())
        with self.assertNumQueries(1):
            row = booking_payload_rows(Appointment.objects.filter(pk=booking.pk)).get()
            data = BookingData(row).data
        self.assertEqual((data["patient_name"], data["provider_name"], data["kind"]),
                         ("Synthetic Patient", "Synthetic Doctor", "center"))
        self.assertIn("password", row.patient.get_deferred_fields())
        self.assertIn("password", row.clinic.doctor.get_deferred_fields())
        self.assertIn("bio", row.clinic.get_deferred_fields())

    def test_locked_schedule_combines_availability_and_capacity_in_one_query(self):
        from datetime import timedelta
        from django.utils.timezone import localdate
        from .appointments import locked_clinic_schedule
        from .models import Clinic, Shift
        doctor = Account.objects.create_user("schedule-projection-doctor", role="doctor")
        clinic = Clinic.objects.create(doctor=doctor, daily_limit=9)
        today = localdate()
        weekday = today.isoweekday() % 7
        Shift.objects.create(clinic=clinic, weekday=weekday, starts="08:00", ends="10:00", daily_limit=5)
        Shift.objects.create(clinic=clinic, weekday=weekday, starts="10:00", ends="12:00", daily_limit=3)
        Shift.objects.create(clinic=clinic, weekday=weekday, starts="12:00", ends="14:00", daily_limit=1,
                             is_available=False)
        with self.assertNumQueries(1):
            self.assertEqual(locked_clinic_schedule(clinic.pk, today), {"shifts": 2, "capacity": 3})
        self.assertEqual(locked_clinic_schedule(clinic.pk, today + timedelta(days=1)),
                         {"shifts": 0, "capacity": None})
        doctor.is_active = False
        doctor.save(update_fields=["is_active"])
        self.assertIsNone(locked_clinic_schedule(clinic.pk, today))

    def test_booking_creation_snapshot_counts_occupancy_without_multiplying_shifts(self):
        from django.utils.timezone import localdate
        from .appointments import locked_clinic_schedule
        from .models import Appointment, Clinic, Shift
        doctor = Account.objects.create_user("snapshot-doctor", role="doctor")
        patient = Account.objects.create_user("snapshot-patient")
        other = Account.objects.create_user("snapshot-other")
        clinic = Clinic.objects.create(doctor=doctor, daily_limit=9)
        today = localdate()
        weekday = today.isoweekday() % 7
        Shift.objects.create(clinic=clinic, weekday=weekday, starts="08:00", ends="10:00", daily_limit=5)
        Shift.objects.create(clinic=clinic, weekday=weekday, starts="10:00", ends="12:00", daily_limit=3)
        with self.assertNumQueries(1):
            self.assertEqual(locked_clinic_schedule(clinic.pk, today, patient.pk),
                             {"shifts": 2, "capacity": 3, "total": 0, "existing": 0})
        for owner, state in ((patient, "pending"), (other, "completed"), (other, "cancelled")):
            Appointment.objects.create(clinic=clinic, patient=owner, requested_date=today, status=state)
        with self.assertNumQueries(1):
            self.assertEqual(locked_clinic_schedule(clinic.pk, today, patient.pk),
                             {"shifts": 2, "capacity": 3, "total": 2, "existing": 1})
        self.assertEqual(locked_clinic_schedule(clinic.pk, today, other.pk),
                         {"shifts": 2, "capacity": 3, "total": 2, "existing": 0})


class ContendedBookingTests(TransactionTestCase):
    def test_active_patient_existence_check_still_locks_the_account(self):
        from concurrent.futures import ThreadPoolExecutor
        from types import SimpleNamespace
        from django.db import DatabaseError, connections, transaction
        from .care_common import lock_active_patient
        patient = Account.objects.create_user("locked-patient")

        def competing_archive_lock():
            try:
                with transaction.atomic():
                    Account.objects.select_for_update(nowait=True).get(pk=patient.pk)
                return False
            except DatabaseError:
                return True
            finally:
                connections.close_all()

        with transaction.atomic():
            lock_active_patient(SimpleNamespace(user=patient))
            with ThreadPoolExecutor(max_workers=1) as pool:
                self.assertTrue(pool.submit(competing_archive_lock).result(timeout=10))
        with ThreadPoolExecutor(max_workers=1) as pool:
            self.assertFalse(pool.submit(competing_archive_lock).result(timeout=10))

    def test_two_patients_compete_for_the_last_slot(self):
        from concurrent.futures import ThreadPoolExecutor
        from threading import Barrier
        from django.db import connections
        from django.utils.timezone import localdate
        from .models import Clinic, Shift, Appointment

        cache.clear()
        today = localdate()
        clinic = Clinic.objects.create(doctor=Account.objects.create_user("doctor", role="doctor"), daily_limit=1)
        Shift.objects.create(clinic=clinic, weekday=today.isoweekday() % 7, starts="00:00", ends="23:59")
        patients = [Account.objects.create_user("patient-a"), Account.objects.create_user("patient-b")]
        gate = Barrier(2)
        def request_booking(patient):
            try:
                browser = Client()
                browser.force_login(patient)
                gate.wait(timeout=10)
                return browser.post("/v2/bookings", {"kind": "doctor", "doctor_id": str(clinic.pk),
                                    "requested_date": today.isoformat()}, "application/json").status_code
            finally:
                connections.close_all()
        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sorted(pool.map(request_booking, patients)), [201, 409])
        self.assertEqual(Appointment.objects.count(), 1)

class MobileCancellationTests(TestCase):
    def test_patient_cancellation_clears_queue_and_notifies_only_once(self):
        from django.utils import timezone
        from .models import Clinic, Appointment, QueueEntry, Notice
        patient = Account.objects.create_user("cancel-owner")
        other = Account.objects.create_user("cancel-other")
        doctor = Account.objects.create_user("cancel-doctor", role="doctor")
        clinic = Clinic.objects.create(doctor=doctor, daily_limit=1)
        day = timezone.localdate()
        booking = Appointment.objects.create(clinic=clinic, patient=patient, requested_date=day, status="confirmed", appointment_at=timezone.now())
        entry = QueueEntry.objects.create(clinic=clinic, appointment=booking, day=day, number=1)
        data = {"kind":"doctor", "appointment_id":str(booking.pk), "action":"cancel", "cancellation_reason":"fixture reason"}
        self.client.force_login(other)
        self.assertEqual(self.client.post("/v2/bookings/decision", data, "application/json").status_code, 404)
        self.assertFalse(Notice.objects.filter(recipient__in=(patient, doctor, other)).exists())
        self.client.force_login(patient)
        response = self.client.post("/v2/bookings/decision", data, "application/json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["kind"], "doctor")
        self.assertEqual(response.json()["status"], "cancelled")
        booking.refresh_from_db()
        self.assertEqual(booking.cancellation_reason, "fixture reason")
        self.assertEqual(response.json()["cancellation_reason"], "fixture reason")
        entry.refresh_from_db()
        self.assertEqual(entry.status, "cancelled")
        for recipient in (doctor, patient):
            self.assertEqual(Notice.objects.filter(recipient=recipient).count(), 1)
        self.assertEqual(self.client.post("/v2/bookings/decision", data, "application/json").status_code, 409)
        for recipient in (doctor, patient):
            self.assertEqual(Notice.objects.filter(recipient=recipient).count(), 1)
        self.assertFalse(Notice.objects.filter(recipient=other).exists())

    def test_center_cancellation_releases_capacity(self):
        from django.utils.timezone import localdate
        from .models import Clinic, Appointment, Shift, Notice
        patient = Account.objects.create_user("center-cancel-patient")
        doctor = Account.objects.create_user("center-cancel-doctor", role="center_doctor")
        center = Account.objects.create_user("center-cancel-center", role="medical_center")
        clinic = Clinic.objects.create(doctor=doctor, center=center, daily_limit=1)
        day = localdate()
        Shift.objects.create(clinic=clinic, weekday=day.isoweekday() % 7, starts="00:00", ends="23:59")
        booking = Appointment.objects.create(clinic=clinic, patient=patient, requested_date=day)
        self.client.force_login(patient)
        data = {"kind": "doctor", "appointment_id": str(booking.pk), "action": "cancel"}
        self.assertEqual(self.client.post("/v2/bookings/decision", data, "application/json").status_code, 404)
        data["kind"] = "center"
        response = self.client.post("/v2/bookings/decision", data, "application/json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["kind"], "center")
        self.assertEqual(response.json()["status"], "cancelled")
        self.assertEqual(Notice.objects.filter(recipient=center).count(), 1)
        self.assertEqual(Notice.objects.filter(recipient=doctor).count(), 1)
        response = self.client.post("/v2/bookings", {"kind": "center", "doctor_id": str(doctor.pk),
            "center_id": str(center.pk), "requested_date": day.isoformat()}, "application/json")
        self.assertEqual(response.status_code, 201)
        self.assertNotEqual(response.json()["id"], str(booking.pk))

    def test_nearby_filters_non_bookable_doctors_and_sorts_distance(self):
        from .models import Clinic, ProviderLocation
        patient = Account.objects.create_user("nearby-patient")
        near = Account.objects.create_user("nearby-near", role="doctor")
        far = Account.objects.create_user("nearby-far", role="doctor")
        inactive = Account.objects.create_user("nearby-inactive", role="doctor", is_active=False)
        missing_clinic = Account.objects.create_user("nearby-no-clinic", role="doctor")
        center = Account.objects.create_user("nearby-center", role="medical_center")
        for doctor in (near, far, inactive):
            Clinic.objects.create(doctor=doctor, daily_limit=3)
        for account, lat in ((near, 32.01), (far, 32.03), (inactive, 32.001),
                             (missing_clinic, 32.002), (center, 32.003)):
            ProviderLocation.objects.create(account=account, latitude=lat, longitude=44)
        self.client.force_login(patient)
        url = "/v2/providers/nearby?kind=doctors"
        response = self.client.post(url, {"latitude": 32, "longitude": 44}, "application/json")
        self.assertEqual(response.status_code, 200)
        items = response.json()
        self.assertEqual([row["account_id"] for row in items], [str(near.pk), str(far.pk)])
        self.assertGreater(items[0]["distance_km"], 0)
        self.assertLess(items[0]["distance_km"], items[1]["distance_km"])
        self.assertEqual(self.client.post(url, {"latitude": 91, "longitude": 44}, "application/json").status_code, 400)
        self.client.force_login(near)
        self.assertEqual(self.client.post(url, {"latitude": 32, "longitude": 44}, "application/json").status_code, 403)

    def test_patient_booking_availability_and_scoped_clinic_summary(self):
        from datetime import datetime, timedelta
        from booking.contracts import BAGHDAD
        from .models import Appointment, Clinic, Shift
        patient = Account.objects.create_user("availability-patient")
        another = Account.objects.create_user("availability-other")
        doctor = Account.objects.create_user("availability-doctor", role="doctor")
        outside = Account.objects.create_user("availability-outside", role="doctor")
        clinic = Clinic.objects.create(doctor=doctor, daily_limit=1, consultation_fee=15000)
        Clinic.objects.create(doctor=outside, daily_limit=5, consultation_fee=90000)
        today = datetime.now(BAGHDAD).date()
        tomorrow = today + timedelta(days=1)
        Shift.objects.create(clinic=clinic, weekday=today.isoweekday() % 7, starts="00:00", ends="23:59")
        booking = Appointment.objects.create(clinic=clinic, patient=patient, requested_date=today)
        url = f"/v2/clinics/{clinic.pk}/schedule"
        self.client.force_login(patient)
        self.assertEqual(self.client.get(url).json()["booking_days"], [
            {"day": today.isoformat(), "status": "existing"},
            {"day": tomorrow.isoformat(), "status": "closed"},
            {"day": (today + timedelta(days=2)).isoformat(), "status": "closed"},
        ])
        self.client.force_login(another)
        self.assertEqual(self.client.get(url).json()["booking_days"][0]["status"], "full")
        booking.status = "cancelled"
        booking.save(update_fields=["status"])
        self.assertEqual(self.client.get(url).json()["booking_days"][0]["status"], "available")
        booking.status = "pending"
        booking.save(update_fields=["status"])
        self.client.force_login(doctor)
        response = self.client.get("/v2/clinics/managed?summary=1")
        self.assertEqual(response.status_code, 200)
        rows = response.json()["results"]
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["doctor_id"], str(doctor.pk))
        self.assertEqual(rows[0]["today_patients"], 1)
        self.assertEqual(rows[0]["pending_count"], 1)
        self.assertEqual(float(rows[0]["consultation_fee"]), 15000)

    def test_nearby_center_physician_has_public_center_location(self):
        from .models import Clinic, ProviderLocation
        patient = Account.objects.create_user("map-patient")
        center = Account.objects.create_user("map-center", role="medical_center")
        physician = Account.objects.create_user("map-doctor", role="center_doctor", full_name="Synthetic clinician")
        Clinic.objects.create(doctor=physician, center=center, daily_limit=5, specialty_name="الباطنية")
        ProviderLocation.objects.create(account=center, latitude=32.01, longitude=44.02)
        self.client.force_login(patient)
        response = self.client.post("/v2/providers/nearby?kind=doctors",
                                    {"latitude": 32, "longitude": 44}, "application/json")
        self.assertEqual(response.status_code, 200)
        item = response.json()[0]
        self.assertEqual(item["account_id"], str(physician.pk))
        self.assertEqual(item["center_id"], str(center.pk))
        self.assertEqual(item["specialty"], "الباطنية")
        self.assertEqual(item["latitude"], 32.01)
        self.assertEqual(item["longitude"], 44.02)

    def test_catalog_specialty_search(self):
        from .models import Clinic
        patient = Account.objects.create_user("specialty-patient")
        doctor = Account.objects.create_user("specialty-doctor", role="doctor", full_name="Synthetic clinician")
        Clinic.objects.create(doctor=doctor, daily_limit=4, specialty_name="الباطنية")
        self.client.force_login(patient)
        response = self.client.get("/v2/catalog/doctors", {"q": "الباطنية"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual([r["doctor_id"] for r in response.json()["results"]], [str(doctor.pk)])

    def test_cancelled_queue_cannot_be_called(self):
        from django.utils.timezone import localdate
        from .models import Clinic, Appointment, QueueEntry
        patient = Account.objects.create_user("queue-cancel-patient")
        doctor = Account.objects.create_user("queue-cancel-doctor", role="doctor")
        clinic = Clinic.objects.create(doctor=doctor, daily_limit=2)
        booking = Appointment.objects.create(clinic=clinic, patient=patient, requested_date=localdate(), status="confirmed")
        entry = QueueEntry.objects.create(clinic=clinic, appointment=booking, day=localdate(), number=1)
        self.client.force_login(patient)
        self.assertEqual(self.client.post("/v2/bookings/decision", {"kind":"doctor","appointment_id":str(booking.pk),"action":"cancel"}, "application/json").status_code, 200)
        self.client.force_login(doctor)
        self.assertEqual(self.client.patch(f"/v2/queue/{entry.pk}", {"status":"called"}, "application/json").status_code, 409)
