from secrets import token_urlsafe

_FIXTURE_CREDENTIAL_1 = "FixtureA1!" + token_urlsafe(24)

import base64
from datetime import timedelta
from io import BytesIO
from unittest.mock import Mock, patch
from PIL import Image
from cryptography.hazmat.primitives import serialization
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from django.utils import timezone
from py_vapid import Vapid
from .models import Account, ChatImage, Delivery, Device, EmergencyChat, Membership, Notice
from .push import enqueue, process_one


class DeliveryTests(TestCase):
    def setUp(self):
        cache.clear()
        self.patient = Account.objects.create_user("test-patient")
        self.client.force_login(self.patient)

    def test_image_scope_mime_and_close(self):
        doctor = Account.objects.create_user("responder", role="emergency_doctor")
        chat = EmergencyChat.objects.create(patient=self.patient, doctor=doctor)
        path = f"/v2/emergency/chats/{chat.pk}/images"
        for fmt in ("JPEG", "PNG", "WEBP"):
            buf = BytesIO()
            Image.new("RGB", (3, 3)).save(buf, fmt)
            blob = buf.getvalue()
            res = self.client.post(path, {"image": SimpleUploadedFile("image.bin", blob)})
            self.assertEqual(res.status_code, 201, res.content)
            url = path + "/" + str(res.json()["id"])
            self.assertEqual(self.client.get(url).content, blob)
        self.assertEqual(self.client.post(path, {"image": SimpleUploadedFile("bad.jpg", b"bad")}).status_code, 400)
        self.assertEqual(self.client.post(path, {"image": SimpleUploadedFile("big", b"x"*(5*1024**2+1))}).status_code, 400)
        self.client.force_login(Account.objects.create_user("other"))
        self.assertEqual(self.client.get(url).status_code, 404)
        self.client.force_login(doctor)
        self.assertEqual(self.client.get(url).status_code, 200)
        self.assertEqual(self.client.delete(f"/v2/emergency/chats/{chat.pk}/messages").status_code, 204)
        self.assertFalse(ChatImage.objects.exists())
        self.assertEqual(self.client.get(url).status_code, 404)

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

    def test_public_chat_token_for_images_and_messages(self):
        doctor = Account.objects.create_user("emergency", role="emergency_doctor")
        self.client.logout()
        res = self.client.post("/v2/emergency/guest", {"full_name": "Guest Fixture"}, "application/json")
        pk, token = res.json()["chat_id"], res.json()["token"]
        url = f"/v2/emergency/guest/{pk}"
        self.assertEqual(self.client.get(url+"/messages").status_code, 404)
        headers = {"HTTP_X_CHAT_TOKEN": token}
        buf = BytesIO()
        Image.new("RGB", (2, 2)).save(buf, "PNG")
        res = self.client.post(url+"/images", {"image": SimpleUploadedFile("x", buf.getvalue())}, **headers)
        self.assertEqual(res.status_code, 201)
        self.assertEqual(self.client.get(url+"/messages", **headers).json()["results"][0]["attachment_mime"], "image/png")
        image_url = f"{url}/images/{res.json()['id']}"
        self.assertEqual(self.client.get(image_url).status_code, 404)
        image = self.client.get(image_url, **headers)
        self.assertEqual(image.status_code, 200)
        self.assertEqual(image["Cache-Control"], "private, no-store")
        self.assertEqual(image.content, buf.getvalue())
        self.assertEqual(self.client.delete(url+"/messages", **headers).status_code, 405)
        self.client.force_login(doctor)
        path = f"/v2/emergency/chats/{pk}/messages"
        self.assertEqual(self.client.put(path, {}, "application/json").status_code, 204)
        self.assertEqual(self.client.delete(path).status_code, 204)
        self.assertEqual(self.client.get(url+"/messages", **headers).status_code, 404)

        self.assertEqual(self.client.get(image_url, **headers).status_code, 404)
        self.assertFalse(ChatImage.objects.exists())

    def test_new_chats_require_an_active_emergency_doctor(self):
        public_routes = {
            "/v2/emergency/guest": {"full_name": "Guest Fixture"},
            "/functions/v1/emergency-chat": {"action": "create_chat", "name": "Guest Fixture"},
        }
        doctor = Account.objects.create_user(
            "emergency", role="emergency_doctor", password=_FIXTURE_CREDENTIAL_1, is_active=False,
        )
        Account.objects.create_user("other-doctor", role="doctor")
        admin = Account.objects.create_user("emergency-admin", role="admin")
        access = f"/v2/admin/accounts/{doctor.pk}/access"

        def assert_unavailable():
            self.client.logout()
            for path, data in public_routes.items():
                self.assertEqual(self.client.post(path, data, "application/json").status_code, 503)
            self.client.force_login(self.patient)
            self.assertEqual(self.client.post("/v2/emergency/chats").status_code, 503)
            self.assertFalse(EmergencyChat.objects.exists())

        assert_unavailable()
        self.client.force_login(admin)
        response = self.client.put(access, {"approved": True}, "application/json")
        self.assertEqual(response.status_code, 204)
        today = timezone.localdate()
        membership = Membership.objects.create(account=doctor, starts=today - timedelta(days=7),
                                               ends=today - timedelta(days=1))
        assert_unavailable()
        membership.ends = today
        membership.save(update_fields=["ends"])

        self.client.logout()
        for path, data in public_routes.items():
            with self.subTest(path=path):
                self.assertIn(self.client.post(path, data, "application/json").status_code, (200, 201))
        self.client.force_login(self.patient)
        self.assertEqual(self.client.post("/v2/emergency/chats").status_code, 201)
        self.assertEqual(EmergencyChat.objects.count(), 3)

        self.client.force_login(admin)
        response = self.client.put(access, {"approved": False}, "application/json")
        self.assertEqual(response.status_code, 204)
        self.client.force_login(self.patient)
        self.assertEqual(self.client.post("/v2/emergency/chats").status_code, 503)
        self.assertEqual(EmergencyChat.objects.count(), 3)
