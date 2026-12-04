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

    def test_home_quote_accept_arrive_publish(self):
        provider = HomeProvider.objects.create(account=self.lab,kind="lab")
        row = HomeRequest.objects.create(patient=self.patient,provider=provider,description="fixture",latitude=32,longitude=44)
        path = "home/requests/"+str(row.pk)
        self.assertEqual(self.call(self.lab,"patch",path,{"status":"quoted","quoted_price":5,
                                  "arrival":timezone.now().isoformat()}).status_code,204)
        self.assertEqual(self.call(self.patient,"post",path+"/decision",{"status":"confirmed"}).status_code,204)
        for state in ["en_route","arrived","completed","results_ready"]:
            self.assertEqual(self.call(self.lab,"patch",path,{"status":state,"result":"fixture"}).status_code,204)
        self.assertEqual(self.call(self.patient,"get","home/requests").json()["results"][0]["result"],"fixture")

    def test_lab_files_publish_and_patient_isolation(self):
        from django.conf import settings
        from django.core.files.uploadedfile import SimpleUploadedFile
        from .views import storage
        HomeProvider.objects.create(account=self.lab, kind="lab")
        made = self.call(self.patient,"post","home/requests",{"provider":str(self.lab.pk),"description":"Lab sample",
                                                           "address":"Test street"})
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
