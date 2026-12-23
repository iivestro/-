import base64
from datetime import timedelta
from uuid import uuid4
from unittest.mock import Mock, patch
from cryptography.hazmat.primitives import serialization
from django.core.cache import cache
from django.contrib.sessions.models import Session
from django.test import TestCase, override_settings
from django.utils import timezone
from py_vapid import Vapid
from .models import Account, Delivery, Device, Notice
from .push import enqueue, enqueue_many, process_one


class DeliveryTests(TestCase):
    def setUp(self):
        cache.clear()
        self.patient = Account.objects.create_user("test-patient")
        self.client.force_login(self.patient)

    def test_retired_chat_image_routes_are_unavailable(self):
        for method in ("get", "post", "delete"):
            for path in ("/v2/emergency/chats/1/images", "/v2/emergency/chats/1/images/1"):
                self.assertEqual(getattr(self.client, method)(path).status_code, 404)

    def test_expo_ticket_receipt_and_privacy(self):
        registration = self.client.put("/v2/notifications/devices", {"expo": "ExpoPushToken[synthetic123]"}, "application/json")
        self.assertEqual(registration.status_code, 204)
        notice = Notice.objects.create(audience="patient", body="sensitive fixture")
        enqueue(notice)
        enqueue(notice)
        self.assertEqual(Delivery.objects.count(), 1)
        with patch("native.push.NoRedirect.post") as send:
            send.return_value.json.return_value = {"data": {"status": "ok", "id": "ticket"}}
            self.assertTrue(process_one())
            self.assertNotIn("sensitive", str(send.call_args))
            self.assertEqual(Delivery.objects.get().ticket, "ticket")
            Delivery.objects.update(next_try=timezone.now())
            send.return_value.json.return_value = {"data": {"ticket": {"status": "ok"}}}
            self.assertTrue(process_one())
            self.assertFalse(Delivery.objects.exists())
        self.assertEqual(self.client.put(f"/v2/notifications/{notice.pk}/read").status_code, 204)
        self.assertTrue(self.client.get("/v2/notifications").json()["results"][0]["is_read"])
        self.client.logout()
        self.assertFalse(Device.objects.exists())

    def test_batch_delivery_uses_one_insert_and_preserves_recipient_scope(self):
        doctor = Account.objects.create_user("batch-doctor", role="doctor")
        other = Account.objects.create_user("batch-other")
        inactive = Account.objects.create_user("batch-inactive", is_active=False)
        now = timezone.now()

        def device(account, expired=False):
            session = Session.objects.create(
                session_key=uuid4().hex, expire_date=now + timedelta(hours=-1 if expired else 1),
            )
            return Device.objects.create(
                account=account, session=session, identity=uuid4().hex, subscription={},
            )

        patient_device = device(self.patient)
        doctor_device = device(doctor)
        other_device = device(other)
        device(inactive)
        device(self.patient, expired=True)
        notices = Notice.objects.bulk_create([
            Notice(recipient=self.patient, body="patient"),
            Notice(recipient=doctor, body="doctor"),
            Notice(recipient=inactive, body="inactive"),
            Notice(audience="patient", body="broadcast"),
        ])
        patient_notice, doctor_notice, _, broadcast = notices
        expected = {
            (patient_device.pk, patient_notice.pk), (doctor_device.pk, doctor_notice.pk),
            (patient_device.pk, broadcast.pk), (other_device.pk, broadcast.pk),
        }
        with self.assertNumQueries(1):
            enqueue_many(notices)
        self.assertEqual(set(Delivery.objects.values_list("device_id", "notice_id")), expected)
        enqueue_many(notices)
        self.assertEqual(Delivery.objects.count(), len(expected))
        with self.assertNumQueries(0):
            enqueue_many([])

    def test_web_push_signed_encrypted_and_expired(self):
        signer = Vapid()
        signer.generate_keys()
        def encode(raw):
            return base64.urlsafe_b64encode(raw).decode().rstrip("=")
        key = encode(signer.private_key.private_numbers().private_value.to_bytes(32, "big"))
        public = encode(signer.public_key.public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint))
        registration = {"endpoint": "https://fcm.googleapis.com/fcm/send/synthetic", "keys":
                        {"auth": encode(b"a"*16), "p256dh": public}}
        bad = {**registration, "endpoint": "http://localhost/test"}
        self.assertEqual(self.client.put("/v2/notifications/devices", bad, "application/json").status_code, 400)
        with override_settings(VAPID_PRIVATE_KEY=key):
            self.assertEqual(self.client.get("/v2/notifications/devices").json()["publicKey"], public)
            wrong_account = {**registration, "account_id": str(Account.objects.create_user("other-push").pk)}
            self.assertEqual(self.client.put("/v2/notifications/devices", wrong_account, "application/json").status_code, 409)
            self.assertFalse(Device.objects.exists())
            self.assertEqual(self.client.put("/v2/notifications/devices", registration, "application/json").status_code, 204)
            self.assertEqual(self.client.delete("/v2/notifications/devices", wrong_account, "application/json").status_code, 409)
            self.assertTrue(Device.objects.exists())
            enqueue(Notice.objects.create(recipient=self.patient, body="sensitive fixture"))
            with patch("requests.sessions.Session.send") as send:
                send.return_value = Mock(status_code=410, text="", reason="Gone")
                self.assertTrue(process_one())
                packet = send.call_args.args[0]
                self.assertEqual(packet.headers["Content-Encoding"], "aes128gcm")
                self.assertTrue(packet.headers["Authorization"].startswith("vapid "))
                self.assertNotIn(b"sensitive", packet.body)
                self.assertFalse(send.call_args.kwargs["allow_redirects"])
                self.assertFalse(Device.objects.exists())

    def test_retired_guest_routes_are_unavailable(self):
        self.client.logout()
        for path in ("/v2/emergency/guest", "/v2/emergency/guest/1/messages", "/functions/v1/emergency-chat"):
            for method in ("get", "post"):
                self.assertEqual(getattr(self.client, method)(path).status_code, 404)

    def test_retired_chat_creation_does_not_write_data(self):
        Account.objects.create_user("retired-responder", role="emergency_doctor")
        self.assertEqual(self.client.post("/v2/emergency/chats").status_code, 404)
        from django.db import connection
        self.assertNotIn("native_emergencychat", connection.introspection.table_names())

