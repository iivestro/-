from datetime import datetime,time,timedelta
import json
from unittest.mock import patch
from django.test import Client,TestCase
from django.utils import timezone
from booking.contracts import BAGHDAD
from .models import Account, BookingTarget, BookingDay, Appointment, EmergencyChat, HomeProvider, ApprovalAudit


class RestResourceTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        def user(name,role,**kwargs):
            return Account.objects.create_user(username=name,role=role,approval_status="approved",**kwargs)
        cls.patient=user("rest-p","patient")
        cls.other=user("rest-p2","patient")
        cls.doctor=user("rest-d","doctor")
        cls.emergency=user("rest-e","emergency_doctor")
        cls.rep=user("rest-r","representative")
        cls.provider=user("rest-h","home_service_provider")
        cls.admin=user("rest-a","admin",is_staff=True)
        cls.home=HomeProvider.objects.create(account=cls.provider,kind="laboratory",subscription_expires_at=timezone.now()+timedelta(days=7))
        cls.day=timezone.localdate()+timedelta(days=1)
        cls.target=BookingTarget.objects.create(doctor=cls.doctor,subscription_expires_at=timezone.now()+timedelta(days=7))
        BookingDay.objects.create(target=cls.target,day=cls.day,opens_at=time(9),closes_at=time(18),capacity=1)

    def call(self,actor,method,path,data=None,csrf=True):
        c=Client(enforce_csrf_checks=True)
        if actor is not None:c.force_login(actor)
        headers={}
        if csrf and method!="GET":
            headers={"HTTP_X_CSRFTOKEN":c.get("/api/v1/auth/csrf",secure=True).json()["csrfToken"],"HTTP_ORIGIN":"https://testserver"}
        return c.generic(method,"/api/v1/"+path,data=json.dumps(data) if data is not None else "",content_type="application/json",secure=True,**headers)

    def test_booking(self):
        result=self.call(self.patient,"POST","bookings",{"kind":"doctor","doctor_id":str(self.target.pk),"requested_date":self.day.isoformat()})
        self.assertEqual(result.status_code,201)
        key=result.json()["data"]["id"]
        self.assertEqual(self.call(self.patient,"GET","bookings").json()["data"]["rows"][0]["id"],key)
        self.assertEqual(self.call(self.other,"GET","bookings").json()["data"]["rows"],[])
        self.assertEqual(self.call(self.other,"PATCH","bookings/"+key,{"kind":"doctor","action":"cancel"}).status_code,404)
        self.assertEqual(self.call(self.patient,"PATCH","bookings/"+key,{"kind":"doctor","action":"cancel","appointment_id":key}).status_code,400)
        self.assertEqual(self.call(self.patient,"PATCH","bookings/"+key,{"kind":"doctor","action":"cancel"}).status_code,200)
        self.assertEqual(Appointment.objects.get(pk=key).status,"cancelled")

    def test_emergency(self):
        r=self.call(self.patient,"POST","emergency-chats",{})
        self.assertEqual(r.status_code,200)
        path="emergency-chats/"+r.json()["data"]["id"]
        self.assertEqual(self.call(self.emergency,"GET",path+"/messages").status_code,404)
        self.assertEqual(self.call(self.emergency,"PATCH",path,{}).status_code,200)
        self.assertEqual(self.call(self.patient,"POST",path+"/messages",{"text":"synthetic"}).status_code,201)
        self.assertEqual(self.call(self.other,"GET",path+"/messages").status_code,404)
        self.assertEqual(len(self.call(self.emergency,"GET",path+"/messages").json()["data"]["rows"]),1)
        self.assertEqual(self.call(self.patient,"DELETE",path).status_code,403)
        self.assertEqual(self.call(self.emergency,"DELETE",path).status_code,200)
        self.assertEqual(EmergencyChat.objects.count(),0)

    def test_representatives(self):
        now=datetime.combine(timezone.localdate(),time(8),BAGHDAD)
        with patch("independent.domains.representatives.timezone.localtime",return_value=now):
            result=self.call(self.doctor,"POST","representative-slots",{"starts":"09:00","ends":"10:00","capacity":1})
            self.assertEqual(result.status_code,201)
            slot=result.json()["data"]["id"]
            self.assertEqual(len(self.call(self.rep,"GET","representative-slots").json()["data"]["rows"]),1)
            result=self.call(self.rep,"POST","representative-visits",{"slot_id":slot,"notes":""})
            self.assertEqual(result.status_code,201)
            key=result.json()["data"]["id"]
            self.assertEqual(self.call(self.rep,"POST","representative-visits",{"slot_id":slot,"notes":""}).status_code,409)
            self.assertEqual(self.call(self.rep,"PATCH","representative-visits/"+key,{"status":"rejected","arrival":None}).status_code,403)
            self.assertEqual(self.call(self.doctor,"PATCH","representative-visits/"+key,{"status":"rejected","arrival":None}).status_code,200)

    def test_home_and_admin(self):
        self.assertEqual(self.call(self.patient,"GET","home-providers").status_code,200)
        r=self.call(self.patient,"POST","home-requests",{"provider_id":str(self.home.pk),"description":"synthetic","address":"synthetic","phone":"07000000000","latitude":None,"longitude":None})
        self.assertEqual(r.status_code,201)
        path="home-requests/"+r.json()["data"]["id"]
        self.assertEqual(self.call(self.other,"PATCH",path,{"status":"cancelled","arrival":None}).status_code,404)
        arrival=(timezone.now()+timedelta(minutes=20)).isoformat()
        self.assertEqual(self.call(self.provider,"PATCH",path,{"status":"quoted","arrival":arrival}).status_code,200)
        self.assertEqual(self.call(self.patient,"PATCH",path,{"status":"confirmed","arrival":None}).status_code,200)
        self.assertEqual(self.call(self.patient,"GET","admin/accounts").status_code,403)
        self.assertEqual(self.call(self.admin,"GET","admin/accounts").status_code,200)
        self.assertEqual(self.call(self.admin,"PATCH","admin/accounts/"+str(self.patient.pk),{"status":"suspended"}).status_code,200)
        self.assertEqual(ApprovalAudit.objects.count(),1)
        self.assertEqual(self.call(self.patient,"GET","home-requests").status_code,401)

    def test_access(self):
        self.assertEqual(self.call(None,"GET","bookings").status_code,401)
        self.assertEqual(self.call(self.patient,"POST","emergency-chats",{},csrf=False).status_code,403)
        self.assertEqual(self.call(self.patient,"PUT","bookings",{}).status_code,405)
        self.assertEqual(self.call(self.patient,"GET","bookings?page=1&page=2").status_code,400)
        self.assertEqual(self.call(self.patient,"GET","bookings?patient_id=x").status_code,400)
        self.assertIn("no-store",self.call(self.patient,"GET","bookings")["Cache-Control"])
        self.assertEqual(self.call(self.patient,"GET","medical/reports").status_code,200)
