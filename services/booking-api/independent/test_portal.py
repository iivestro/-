"""Local browser journey uses actual Django HTTP endpoints, not mocked transport."""
import os
import subprocess
from datetime import time, timedelta
from pathlib import Path
from unittest import skipUnless
from django.test import LiveServerTestCase, TestCase
from django.utils import timezone
from .models import Account, BookingTarget, BookingDay, Appointment


class PortalContractTests(TestCase):
    def test_portal_asset_scope(self):
        r=self.client.get("/")
        self.assertEqual(r.status_code,200)
        self.assertIn("connect-src 'self'",r["Content-Security-Policy"])
        self.assertContains(r,"/local-assets/booking-form.js")
        self.assertEqual(self.client.get("/local-assets/portal.js").status_code,200)
        self.assertEqual(self.client.get("/local-assets/settings.py").status_code,404)
        self.assertEqual(self.client.post("/v1/bookings/directory",{"page":0},content_type="application/json").status_code,401)


@skipUnless(os.environ.get("HADER_LOCAL_BROWSER_TEST")=="1","requires installed local Chromium and React")
class PortalBrowserTests(LiveServerTestCase):
    host="localhost"

    def test_browser_booking_roundtrip(self):
        patient=Account.objects.create_user(username="fixture-patient",password="synthetic-fixture-only",role="patient",approval_status="approved")
        doctor=Account.objects.create_user(username="fixture-doctor",password="synthetic-fixture-only",role="doctor",approval_status="approved")
        other=Account.objects.create_user(username="fixture-other",password="synthetic-fixture-only",role="patient",approval_status="approved")
        target=BookingTarget.objects.create(doctor=doctor,subscription_expires_at=timezone.now()+timedelta(days=7))
        day=timezone.localdate()+timedelta(days=1)
        BookingDay.objects.create(target=target,day=day,opens_at=time(9),closes_at=time(18),capacity=2)
        root=Path(__file__).resolve().parents[3]
        subprocess.run(["node",str(Path(__file__).with_name("portal")/"browser-test.cjs"),self.live_server_url,day.isoformat()],cwd=root,check=True,timeout=100)
        row=Appointment.objects.get(patient=patient,target=target)
        self.assertEqual(row.status,"cancelled")
        self.assertFalse(Appointment.objects.filter(patient=other).exists())
