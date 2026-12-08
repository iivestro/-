import base64
from unittest.mock import Mock, patch
from cryptography.hazmat.primitives import serialization
from django.core.cache import cache
from django.test import TestCase, override_settings
from django.utils import timezone
from py_vapid import Vapid
from .models import Account, Delivery, Device, Notice
from .push import allowed_push_host, enqueue, process_one


class DeliveryTests(TestCase):
    def setUp(self):
        cache.clear()
        self.patient = Account.objects.create_user("test-patient")
        self.client.force_login(self.patient)

    def test_push_hosts_have_bounded_dns_labels_and_exact_suffixes(self):
        for host in (
            "fcm.googleapis.com",
            "updates.push.services.mozilla.com",
            "push.apple.com",
            "a.b.notify.windows.com",
        ):
            self.assertTrue(allowed_push_host(host))
        for host in (
            None,
            "push.apple.com.example.invalid",
            "evilpush.apple.com",
            "a..push.apple.com",
            "-" * 64 + ".push.apple.com",
            "a." * 128 + "push.apple.com",
        ):
            self.assertFalse(allowed_push_host(host))

    def test_retired_chat_image_routes_are_unavailable(self):
        for method in ("get", "post", "delete"):
            for path in ("/v2/emergency/chats/1/images", "/v2/emergency/chats/1/images/1"):
                self.assertEqual(getattr(self.client, method)(path).status_code, 404)

    def test_expo_ticket_receipt_and_privacy(self):
        registration = self.client.put(
            "/v2/notifications/devices", {"expo": "ExpoPushToken[synthetic123]"}, "application/json"
        )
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

    def test_web_push_signed_encrypted_and_expired(self):
        signer = Vapid()
        signer.generate_keys()

        def encode(raw):
            return base64.urlsafe_b64encode(raw).decode().rstrip("=")

        key = encode(signer.private_key.private_numbers().private_value.to_bytes(32, "big"))
        public = encode(
            signer.public_key.public_bytes(
                serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
            )
        )
        registration = {
            "endpoint": "https://fcm.googleapis.com/fcm/send/synthetic",
            "keys": {"auth": encode(b"a" * 16), "p256dh": public},
        }
        bad = {**registration, "endpoint": "http://localhost/test"}
        self.assertEqual(
            self.client.put("/v2/notifications/devices", bad, "application/json").status_code, 400
        )
        with override_settings(VAPID_PRIVATE_KEY=key):
            self.assertEqual(
                self.client.get("/v2/notifications/devices").json()["publicKey"], public
            )
            wrong_account = {
                **registration,
                "account_id": str(Account.objects.create_user("other-push").pk),
            }
            self.assertEqual(
                self.client.put(
                    "/v2/notifications/devices", wrong_account, "application/json"
                ).status_code,
                409,
            )
            self.assertFalse(Device.objects.exists())
            self.assertEqual(
                self.client.put(
                    "/v2/notifications/devices", registration, "application/json"
                ).status_code,
                204,
            )
            self.assertEqual(
                self.client.delete(
                    "/v2/notifications/devices", wrong_account, "application/json"
                ).status_code,
                409,
            )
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
        for path in (
            "/v2/emergency/guest",
            "/v2/emergency/guest/1/messages",
            "/functions/v1/emergency-chat",
        ):
            for method in ("get", "post"):
                self.assertEqual(getattr(self.client, method)(path).status_code, 404)

    def test_retired_chat_creation_does_not_write_data(self):
        Account.objects.create_user("retired-responder", role="emergency_doctor")
        self.assertEqual(self.client.post("/v2/emergency/chats").status_code, 404)
        from django.db import connection

        self.assertNotIn("native_emergencychat", connection.introspection.table_names())
