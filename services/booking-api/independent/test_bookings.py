import json
from datetime import datetime, time, timedelta
from django.db import IntegrityError, transaction
from django.test import Client, TestCase
from django.utils import timezone
from booking.contracts import BAGHDAD
from .models import Account, BookingTarget, BookingDay, Appointment


class IndependentBookingsTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        def account(name, role):
            return Account.objects.create_user(username=name, role=role, approval_status="approved")
        cls.patient = account("patient-one", "patient")
        cls.other = account("patient-two", "patient")
        cls.doctor = account("doctor-one", "doctor")
        cls.other_doctor = account("doctor-two", "doctor")
        cls.center = account("center-one", "medical_center")
        cls.other_center = account("center-two", "medical_center")
        cls.rep = account("rep-one", "representative")
        cls.day = timezone.localdate() + timedelta(days=1)
        cls.target = BookingTarget.objects.create(doctor=cls.doctor, subscription_expires_at=timezone.now()+timedelta(days=7))
        cls.center_target = BookingTarget.objects.create(doctor=cls.doctor, center=cls.center, subscription_expires_at=timezone.now()+timedelta(days=7))
        for target, capacity in [(cls.target, 2), (cls.center_target, 1)]:
            BookingDay.objects.create(target=target, day=cls.day, opens_at=time(9), closes_at=time(18), capacity=capacity)

    def post(self, actor, path, data):
        client = Client(enforce_csrf_checks=True)
        if actor is not None:
            client.force_login(actor)
        csrf = client.get("/v1/auth/csrf", secure=True).json()["csrfToken"]
        return client.post("/v1/bookings"+path, json.dumps(data), content_type="application/json",
                           secure=True, HTTP_X_CSRFTOKEN=csrf, HTTP_ORIGIN="https://testserver")

    def booking(self, actor=None, center=False, changes=None):
        data = {"kind":"center" if center else "doctor", "doctor_id":str((self.center_target if center else self.target).pk),
                "requested_date":self.day.isoformat(), "notes":"synthetic only"}
        if center:
            data["center_id"] = str(self.center.pk)
        data.update(changes or {})
        return self.post(actor or self.patient, "", data)

    def decision(self, actor, row, action, at=None, reason=None, center=False):
        return self.post(actor, "/decision", {"kind":"center" if center else "doctor",
            "appointment_id":row, "action":action, "appointment_at":at, "rejection_reason":reason})

    def time_at(self,hour=10,minute=0):
        return datetime.combine(self.day,time(hour,minute),BAGHDAD).isoformat()

    def test_book_and_confirm(self):
        r = self.booking()
        self.assertEqual(r.status_code, 200)
        row = r.json()["data"]
        self.assertEqual(row["status"],"pending")
        self.assertEqual(self.decision(self.doctor,row["id"],"confirm",self.time_at()).json()["data"]["status"],"confirmed")
        self.assertEqual(Appointment.objects.get(pk=row["id"]).patient_id,self.patient.pk)

    def test_duplicate_and_forged_patient(self):
        self.assertEqual(self.booking().status_code,200)
        self.assertEqual(self.booking().json()["error"],"duplicate_booking")
        self.assertEqual(self.booking(changes={"patient_id":str(self.other.pk)}).status_code,400)
        self.assertEqual(Appointment.objects.count(),1)

    def test_center_capacity_and_center_id(self):
        self.assertEqual(self.booking(center=True,changes={"center_id":str(self.other_center.pk)}).status_code,404)
        self.assertEqual(self.booking(center=True).status_code,200)
        self.assertEqual(self.booking(self.other,center=True).json()["error"],"daily_capacity")

    def test_owner_cancel_and_other_denied(self):
        row=self.booking().json()["data"]["id"]
        self.assertEqual(self.decision(self.other,row,"cancel").status_code,404)
        self.assertEqual(self.decision(self.patient,row,"cancel").json()["data"]["status"],"cancelled")
        self.assertEqual(self.booking().status_code,200)

    def test_provider_owner_and_center(self):
        row=self.booking(center=True).json()["data"]["id"]
        self.assertEqual(self.decision(self.other_center,row,"confirm",self.time_at(),center=True).status_code,404)
        self.assertEqual(self.decision(self.other_doctor,row,"confirm",self.time_at(),center=True).status_code,404)
        self.assertEqual(self.decision(self.center,row,"confirm",self.time_at(),center=True).status_code,200)

    def test_appointment_time_and_state(self):
        row=self.booking().json()["data"]["id"]
        self.assertEqual(self.decision(self.doctor,row,"confirm",self.time_at(20)).json()["error"],"outside_schedule")
        self.assertEqual(self.decision(self.doctor,row,"complete").json()["error"],"invalid_transition")
        self.assertEqual(self.decision(self.doctor,row,"confirm",self.time_at()).status_code,200)
        self.assertEqual(self.decision(self.doctor,row,"complete").json()["error"],"arrival_not_reached")
        self.assertEqual(self.decision(self.doctor,row,"reschedule",self.time_at(11)).status_code,200)

    def test_no_double_time_slot(self):
        first=self.booking().json()["data"]["id"]
        second=self.booking(self.other).json()["data"]["id"]
        self.assertEqual(self.decision(self.doctor,first,"confirm",self.time_at()).status_code,200)
        self.assertEqual(self.decision(self.doctor,second,"confirm",self.time_at()).json()["error"],"arrival_taken")

    def test_reject_and_capacity_release(self):
        row=self.booking(center=True).json()["data"]["id"]
        self.assertEqual(self.decision(self.center,row,"reject",reason="synthetic",center=True).status_code,200)
        self.assertEqual(self.booking(self.other,center=True).status_code,200)

    def test_expired_or_suspended_provider(self):
        BookingTarget.objects.filter(pk=self.target.pk).update(subscription_expires_at=timezone.now()-timedelta(days=1))
        self.assertEqual(self.booking().json()["error"],"provider_unavailable")
        Account.objects.filter(pk=self.center.pk).update(approval_status="suspended")
        self.assertEqual(self.booking(center=True).json()["error"],"provider_unavailable")

    def test_roles_and_session(self):
        self.assertEqual(self.booking(self.rep).status_code,403)
        self.assertEqual(self.post(None,"/list",{"page":0}).status_code,401)
        Account.objects.filter(pk=self.patient.pk).update(approval_status="suspended")
        self.assertEqual(self.booking().status_code,401)

    def test_list_is_scoped(self):
        self.booking()
        self.booking(self.other,center=True)
        for actor,count in [(self.patient,1),(self.other,1),(self.doctor,2),(self.center,1),(self.other_doctor,0)]:
            r=self.post(actor,"/list",{"page":0})
            self.assertEqual(r.status_code,200)
            self.assertEqual(len(r.json()["data"]["rows"]),count)
        self.assertEqual(self.post(self.rep,"/list",{"page":0}).status_code,403)
        self.assertEqual(self.post(self.patient,"/list",{"page":True}).status_code,400)

    def test_database_constraints(self):
        Appointment.objects.create(patient=self.patient,target=self.target,day=self.day)
        with self.assertRaises(IntegrityError), transaction.atomic():
            Appointment.objects.create(patient=self.patient,target=self.target,day=self.day)
        with self.assertRaises(IntegrityError), transaction.atomic():
            Appointment.objects.create(patient=self.other,target=self.target,day=self.day,status="confirmed")

    def test_csrf_and_duplicate_json(self):
        client=Client(enforce_csrf_checks=True)
        client.force_login(self.patient)
        self.assertEqual(client.post("/v1/bookings/list",'{"page":0}',content_type="application/json",secure=True).status_code,403)
        csrf=client.get("/v1/auth/csrf",secure=True).json()["csrfToken"]
        self.assertEqual(client.post("/v1/bookings/list",'{"page":0,"page":1}',content_type="application/json",secure=True,
            HTTP_X_CSRFTOKEN=csrf,HTTP_ORIGIN="https://testserver").status_code,400)
