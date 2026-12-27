from .test_documents_fixture import sample_pdf
from datetime import timedelta
from django.core.cache import cache
from django.test import TestCase
from django.utils import timezone
from .models import Account, Appointment, Clinic, HomeProvider, HomeRequest


class PortalCompatibilityTests(TestCase):
    def setUp(self):
        cache.clear()
        self.admin = Account.objects.create_user("admin", role="admin")
        self.patient = Account.objects.create_user("+9647700000001")
        self.doctor = Account.objects.create_user("doctor", role="doctor")
        self.lab = Account.objects.create_user("lab", role="home_service_provider")

    def call(self, user, method, path, data=None):
        self.client.force_login(user)
        return getattr(self.client, method)("/v2/"+path, data or {}, content_type="application/json")

    def test_directory_reminders_contacts_and_offers(self):
        geo = "admin/locations/"+str(self.doctor.pk)
        point = {"latitude":32.0,"longitude":44.0}
        self.assertEqual(self.call(self.admin,"put",geo,point).status_code,204)
        self.assertEqual(self.call(self.patient,"put",geo,point).status_code,403)
        near = self.call(self.patient,"post","providers/nearby",point).json()
        self.assertEqual(near[0]["account_id"],str(self.doctor.pk))
        now = timezone.now()+timedelta(hours=2)
        row = Appointment.objects.create(patient=self.patient,clinic=Clinic.objects.create(doctor=self.doctor,daily_limit=2),
                          requested_date=now.date(),appointment_at=now,status="confirmed")
        self.assertEqual(self.call(self.patient,"get","bookings/reminders").json()[0]["id"],str(row.pk))
        url = "admin/profiles/"+str(self.patient.pk)+"/phone"
        self.assertEqual(self.call(self.admin,"put",url,{"phone":"07700000002"}).status_code,204)
        self.assertEqual(self.call(self.patient,"get","profile/phone").json()["phone"],"+9647700000002")
        self.call(self.admin,"post","offers",{"audience":"doctor","body":"Doctor example"})
        self.call(self.admin,"post","offers",{"audience":"center","body":"Center example"})
        self.assertEqual(len(self.call(self.doctor,"get","offers").json()["results"]),1)

    def test_representative_renewal_preserves_current_period_and_rejects_stale_retries(self):
        from .models import Membership, RepresentativeProfile

        representative = Account.objects.create_user("renew-representative", role="representative")
        profile = RepresentativeProfile.objects.create(account=representative, employer_type="company",
                                                       employer_name="Synthetic employer", status="pending")
        route = f"admin/representatives/{representative.pk}/renew"
        self.assertEqual(self.call(self.patient, "post", route, {"expected_ends": None}).status_code, 403)
        self.assertEqual(self.call(self.admin, "post", route, {"expected_ends": None}).status_code, 409)
        profile.status = "approved"
        profile.save(update_fields=["status"])
        today = timezone.localdate()
        expired = today - timedelta(days=1)
        Membership.objects.create(account=representative, starts=today - timedelta(days=31), ends=expired)
        expired_request = {"expected_ends": expired.isoformat()}
        self.assertEqual(self.call(representative, "get", "representatives/visits").status_code, 403)
        self.assertEqual(self.call(self.admin, "post", route, expired_request).status_code, 204)
        self.assertEqual(self.call(self.admin, "post", route, expired_request).status_code, 409)
        self.assertEqual(self.call(representative, "get", "representatives/visits").status_code, 200)
        first_end = today + timedelta(days=30)
        self.assertEqual(self.call(self.admin, "post", route, {"expected_ends": first_end.isoformat()}).status_code, 204)
        period = Membership.objects.get(account=representative)
        self.assertEqual((period.starts, period.ends), (today, today + timedelta(days=60)))

    def test_home_requests_preserve_legacy_decisions_and_scoped_queue_counts(self):
        from datetime import datetime, time
        from booking.contracts import BAGHDAD

        provider = HomeProvider.objects.create(account=self.lab, kind="lab")
        alternate = HomeProvider.objects.create(account=Account.objects.create_user("second-provider"),
                                                kind="nurse_male")
        other = Account.objects.create_user("other-visit-patient")
        today = datetime.now(BAGHDAD).date()
        arrival = datetime.combine(today, time(0, 20), BAGHDAD)
        for when, state, assigned in (
            (arrival - timedelta(minutes=25), "confirmed", provider),
            (arrival - timedelta(minutes=10), "completed", provider),
            (arrival - timedelta(minutes=10), "arrived", alternate),
            (arrival - timedelta(minutes=5), "en_route", provider),
            (arrival - timedelta(minutes=2), "accepted", provider),
            (arrival, "confirmed", provider),
        ):
            HomeRequest.objects.create(patient=other, provider=assigned, arrival=when,
                                       status=state, description="Private details")
        mine = HomeRequest.objects.create(patient=self.patient, provider=provider, status="quoted",
                                          arrival=arrival, latitude=32, longitude=44, description="My visit")
        url = f"home/requests/{mine.pk}/decision"
        self.assertEqual(self.call(other, "post", url, {"status": "confirmed"}).status_code, 404)
        self.assertEqual(self.call(self.patient, "post", url, {"status": "confirmed"}).status_code, 204)
        self.assertEqual(self.call(self.patient, "post", url, {"status": "confirmed"}).status_code, 409)
        rows = self.call(self.patient, "get", "home/requests").json()["results"]
        self.assertEqual([row["id"] for row in rows], [mine.pk])
        self.assertEqual(rows[0]["patients_ahead"], 3)
        self.assertEqual(rows[0]["status"], "confirmed")
        self.assertNotIn("Private details", str(rows))
        provider_rows = self.call(self.lab, "get", "home/requests").json()["results"]
        self.assertTrue(provider_rows)
        self.assertTrue(all("patients_ahead" not in row for row in provider_rows))
        mine.refresh_from_db()
        self.assertEqual((mine.latitude, mine.longitude), (32, 44))
        self.assertEqual(self.call(self.patient, "post", url, {"status": "cancelled"}).status_code, 204)
        rows = self.call(self.patient, "get", "home/requests").json()["results"]
        self.assertIsNone(rows[0]["patients_ahead"])
        self.assertEqual(rows[0]["status"], "cancelled")

    def test_home_gps_requests_require_address_and_are_provider_scoped(self):
        from decimal import Decimal

        target = "home/requests"
        outsider = Account.objects.create_user("unrelated-home-provider", role="home_service_provider")
        HomeProvider.objects.create(account=outsider, kind="lab")
        other_patient = Account.objects.create_user("unrelated-home-patient")
        for kind in ("lab", "nurse_male", "nurse_female"):
            account = Account.objects.create_user("gps-" + kind, role="home_service_provider")
            HomeProvider.objects.create(account=account, kind=kind, services=["fixture service"])
            payload = {"provider": str(account.pk), "description": "Synthetic GPS visit",
                       "latitude": "32.123457", "longitude": "44.123457",
                       "address": "Synthetic street",
                       "contact_phone": "07700000001",
                       "selected_services": ["fixture service"]}
            for field in ("address", "contact_phone", "selected_services"):
                incomplete = {k: v for k, v in payload.items() if k != field}
                self.assertEqual(self.call(self.patient, "post", target, incomplete).status_code, 400)
            self.assertEqual(self.call(self.patient, "post", target, {
                **payload, "selected_services": ["unknown service"]}).status_code, 400)
            created = self.call(self.patient, "post", target, payload)
            self.assertEqual(created.status_code, 201)
            visit = created.json()["id"]
            row = HomeRequest.objects.get(pk=visit)
            self.assertEqual((row.latitude, row.longitude), (Decimal("32.123457"), Decimal("44.123457")))
            assigned = self.call(account, "get", target).json()["results"]
            self.assertEqual([item["id"] for item in assigned], [visit])
            self.assertEqual(assigned[0]["selected_services"], ["fixture service"])
            self.assertEqual(assigned[0]["contact_phone"], "07700000001")
            self.assertEqual(assigned[0]["address"], "Synthetic street")
            self.assertEqual(Decimal(str(assigned[0]["latitude"])), row.latitude)
            self.assertEqual(Decimal(str(assigned[0]["longitude"])), row.longitude)
            self.assertEqual(self.call(outsider, "get", target).json()["results"], [])
            self.assertEqual(self.call(other_patient, "get", target).json()["results"], [])
            self.assertEqual(self.call(self.patient, "post", target, {**payload, "latitude": "91.000000"}).status_code, 400)
            partial = {key: value for key, value in payload.items() if key != "longitude"}
            self.assertEqual(self.call(self.patient, "post", target, partial).status_code, 400)

    def test_home_accept_arrive_publish_without_quote(self):
        provider = HomeProvider.objects.create(account=self.lab,kind="lab")
        row = HomeRequest.objects.create(patient=self.patient,provider=provider,description="fixture",latitude=32,longitude=44)
        path = "home/requests/"+str(row.pk)
        arrival = (timezone.now() + timedelta(days=2)).isoformat()
        self.assertEqual(self.call(self.lab,"patch",path,{
            "status":"quoted","quoted_price":5,"arrival":arrival}).status_code,400)
        self.assertEqual(self.call(self.lab,"patch",path,{
            "status":"accepted"}).status_code,400)
        self.assertEqual(self.call(self.lab,"patch",path,{
            "status":"accepted","arrival":timezone.now().isoformat()}).status_code,400)
        self.assertEqual(self.call(self.lab,"patch",path,{
            "status":"accepted","arrival":arrival,"quoted_price":5}).status_code,400)
        self.assertEqual(self.call(self.patient,"patch",path,{
            "status":"accepted","arrival":arrival}).status_code,403)
        self.assertEqual(self.call(self.lab,"patch",path,{
            "status":"accepted","arrival":arrival}).status_code,204)
        row.refresh_from_db()
        self.assertEqual(row.status, "accepted")
        self.assertIsNone(row.quoted_price)
        self.assertEqual(self.call(self.patient, "get", "home/requests").json()["results"][0]["patients_ahead"], 0)
        self.assertEqual(self.call(self.lab,"patch",path,{
            "status":"completed"}).status_code,409)
        for state in ["en_route","arrived","completed","results_ready"]:
            payload = {"status": state}
            if state == "results_ready":
                payload["result"] = "fixture"
            self.assertEqual(self.call(self.lab,"patch",path,payload).status_code,204)
        result = self.call(self.patient, "get", "home/requests").json()["results"][0]
        self.assertEqual(result["result"], "fixture")
        self.assertIsNone(result["patients_ahead"])

    def test_lab_files_publish_and_patient_isolation(self):
        from django.conf import settings
        from django.core.files.uploadedfile import SimpleUploadedFile
        from .views import storage
        HomeProvider.objects.create(account=self.lab, kind="lab", services=["fixture test"])
        made = self.call(self.patient,"post","home/requests",{"provider":str(self.lab.pk),"description":"Lab sample",
                                                           "address":"Test street",
                                                           "contact_phone":"07700000001",
                                                           "selected_services":["fixture test"]})
        self.assertEqual(made.status_code,201)
        row = HomeRequest.objects.get(pk=made.json()["id"])
        path = f"/v2/home/requests/{row.pk}/files"
        def upload(user, data):
            self.client.force_login(user)
            resp = self.client.post(path, {"file":SimpleUploadedFile("sample.pdf",data,"application/pdf")})
            self.assertEqual(resp.status_code,201)
            pk = resp.json()["id"]
            self.addCleanup(storage().delete_object, Bucket=settings.S3_BUCKET, Key=f"{row.patient_id}/{pk}")
            return path+"/"+pk
        prescription = upload(self.patient,sample_pdf("synthetic prescription"))
        self.client.force_login(self.lab)
        self.assertEqual(b"".join(self.client.get(prescription).streaming_content),sample_pdf("synthetic prescription"))
        row.status="completed"
        row.save(update_fields=["status"])
        result = upload(self.lab,sample_pdf("synthetic lab result"))
        self.client.force_login(self.patient)
        self.assertEqual(self.client.get(result).status_code,404)
        self.assertEqual(self.call(self.lab,"patch",f"home/requests/{row.pk}",{"status":"results_ready"}).status_code,204)
        self.client.force_login(self.patient)
        self.assertEqual(b"".join(self.client.get(result).streaming_content),sample_pdf("synthetic lab result"))
        self.client.force_login(Account.objects.create_user("another"))
        self.assertEqual(self.client.get(result).status_code,404)
