from datetime import datetime, time, timedelta
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from unittest import skipUnless
from django.db import connection, close_old_connections
from django.test import TestCase, TransactionTestCase
from django.utils import timezone
from booking.contracts import BAGHDAD
from .models import (Account, RepresentativeSlot, RepresentativeVisit, HomeProvider,
    HomeRequest, EmergencyChat, EmergencyMessage, ApprovalAudit, BookingTarget, BookingDay, Appointment)
from .operations import dispatch
from .booking_domain import BookingError, create


def account(name,role,**kwargs):
    return Account.objects.create_user(username=name,role=role,approval_status="approved",**kwargs)


class OperationsTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.patient=account("p","patient")
        cls.other=account("p2","patient")
        cls.doctor=account("d","doctor")
        cls.rep=account("r","representative")
        cls.rep2=account("r2","representative")
        cls.emergency=account("e","emergency_doctor")
        cls.emergency2=account("e2","emergency_doctor")
        cls.provider=account("h","home_service_provider")
        cls.admin=account("a","admin",is_staff=True)
        cls.fake_admin=account("a2","admin")
        cls.home=HomeProvider.objects.create(account=cls.provider,kind="laboratory",subscription_expires_at=timezone.now()+timedelta(days=7))

    def call(self,actor,action,**data):
        return dispatch(actor,{"action":action,"data":data})

    def denied(self,actor,action,expected_status,**data):
        with self.assertRaises(BookingError) as e:
            self.call(actor,action,**data)
        self.assertEqual(e.exception.status,expected_status)

    def test_home_workflow_and_ownership(self):
        row=self.call(self.patient,"home_create",provider_id=str(self.home.pk),description="synthetic",address="synthetic address",phone="07000000000",latitude=None,longitude=None)
        self.denied(self.other,"home_decide",404,id=row["id"],status="confirmed",arrival=None)
        arrival=(timezone.now()+timedelta(minutes=20)).isoformat()
        self.call(self.provider,"home_decide",id=row["id"],status="quoted",arrival=arrival)
        self.call(self.patient,"home_decide",id=row["id"],status="confirmed",arrival=None)
        for status in ("en_route","arrived","completed"):
            self.call(self.provider,"home_decide",id=row["id"],status=status,arrival=None)
        self.assertEqual(HomeRequest.objects.get(pk=row["id"]).status,"completed")
        self.assertEqual(self.call(self.other,"home_list",page=0)["rows"],[])

    def test_home_validation(self):
        data=dict(provider_id=str(self.home.pk),description="synthetic",address="",phone="07000000000",latitude=91,longitude=40)
        with self.assertRaises(ValueError):
            self.call(self.patient,"home_create",**data)
        self.denied(self.rep,"home_directory",403,page=0)
        self.assertEqual(HomeRequest.objects.count(),0)

    def test_rep_daily_unique_and_capacity(self):
        from unittest.mock import patch
        now=datetime.combine(timezone.localdate(),time(8),BAGHDAD)
        with patch("independent.domains.representatives.timezone.localtime",return_value=now):
            s=self.call(self.doctor,"rep_slot",starts="09:00",ends="10:00",capacity=1)
            row=self.call(self.rep,"rep_book",slot_id=s["id"],notes="")
            self.denied(self.rep,"rep_book",409,slot_id=s["id"],notes="")
            self.denied(self.rep2,"rep_book",409,slot_id=s["id"],notes="")
            self.denied(self.patient,"rep_list",403,page=0)
            self.assertEqual(len(self.call(self.doctor,"rep_list",page=0)["rows"]),1)
            self.assertEqual(RepresentativeVisit.objects.count(),1)

    def test_chat_claim_isolation_and_delete(self):
        chat=self.call(self.patient,"chat_create")["id"]
        self.call(self.patient,"chat_send",id=chat,text="synthetic")
        self.denied(self.emergency,"chat_read",404,id=chat,page=0)
        self.call(self.emergency,"chat_claim",id=chat)
        self.denied(self.emergency2,"chat_claim",404,id=chat)
        self.denied(self.other,"chat_read",404,id=chat,page=0)
        self.call(self.emergency,"chat_send",id=chat,text="synthetic reply")
        self.assertEqual(len(self.call(self.patient,"chat_read",id=chat,page=0)["rows"]),2)
        self.call(self.emergency,"chat_close",id=chat)
        self.assertEqual(EmergencyChat.objects.count(),0)
        self.assertEqual(EmergencyMessage.objects.count(),0)

    def test_admin_limited_and_audited(self):
        self.denied(self.fake_admin,"admin_list",403,page=0)
        self.denied(self.admin,"admin_approve",404,id=str(self.admin.pk),status="suspended")
        self.call(self.admin,"admin_approve",id=str(self.patient.pk),status="suspended")
        self.patient.refresh_from_db()
        self.assertFalse(self.patient.approved)
        self.assertEqual(ApprovalAudit.objects.count(),1)
        self.denied(self.patient,"chat_create",403)

    def test_unknown_operation_fields(self):
        with self.assertRaises(ValueError):
            self.call(self.patient,"chat_create",patient_id=str(self.other.pk))
        with self.assertRaises(ValueError):
            self.call(self.patient,"anything")


@skipUnless(connection.vendor=="postgresql","requires PostgreSQL row locks")
class ConcurrentBookingTests(TransactionTestCase):
    def test_last_slot_two_simultaneous_requests(self):
        doctor=account("concurrent-doctor","doctor")
        a=account("concurrent-p1","patient")
        b=account("concurrent-p2","patient")
        day=timezone.localdate()+timedelta(days=1)
        target=BookingTarget.objects.create(doctor=doctor,subscription_expires_at=timezone.now()+timedelta(days=7))
        BookingDay.objects.create(target=target,day=day,opens_at=time(9),closes_at=time(18),capacity=1)
        barrier=Barrier(2)
        def run(user_id):
            close_old_connections()
            try:
                actor=Account.objects.get(pk=user_id)
                barrier.wait(timeout=5)
                try:
                    create(actor,{"kind":"doctor","doctor_id":str(target.pk),"requested_date":day.isoformat()})
                    return "accepted"
                except BookingError as error:
                    return error.code
            finally:
                close_old_connections()
        with ThreadPoolExecutor(max_workers=2) as executor:
            futures=[executor.submit(run,pk) for pk in (a.pk,b.pk)]
            results=[f.result(timeout=15) for f in futures]
        self.assertCountEqual(results,["accepted","daily_capacity"])
        self.assertEqual(Appointment.objects.count(),1)
