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
