from secrets import token_urlsafe
from datetime import timedelta
from django.core.cache import cache
from django.test import TestCase, override_settings
from django.utils import timezone
from .ambulance import HospitalForm
from .tasks import clear_expired_ambulance_requests
from .models import Account, AmbulanceRequest, HospitalProfile, Notice, Delegation


@override_settings(HADER_MOBILE_ADMIN_ONLY=True, HADER_ADMIN_MFA_REQUIRED=False)
class AmbulanceTests(TestCase):
    def setUp(self):
        cache.clear()
        self.patient = Account.objects.create_user("fixture-patient", governorate="Najaf")
        self.operator = Account.objects.create_user("fixture-hospital", role="hospital", governorate="Najaf")
        self.outside = Account.objects.create_user("fixture-other-hospital", role="hospital", governorate="Najaf")
        self.hospital = HospitalProfile.objects.create(account=self.operator, ambulance_phone="+9647000000000")
        HospitalProfile.objects.create(account=self.outside, ambulance_phone="07000000001", approved=True)
        self.body = {"hospital": str(self.hospital.pk), "name": "Synthetic Patient",
                     "latitude": "32.000000", "longitude": "44.000000", "consent": True}

    def post(self, route, data):
        return self.client.post(route, data, content_type="application/json")

    def test_only_approved_hospital_can_receive_request_and_confirm(self):
        self.client.force_login(self.patient)
        self.assertEqual(self.post("/v2/ambulance/requests", self.body).status_code, 404)
        self.hospital.approved = True
        self.hospital.save(update_fields=["approved"])
        self.assertEqual(self.post("/v2/ambulance/requests", {**self.body, "consent": False}).status_code, 400)
        self.assertEqual(self.post("/v2/ambulance/requests", {**self.body, "latitude": "91"}).status_code, 400)
        response = self.post("/v2/ambulance/requests", self.body)
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["phone"], self.hospital.ambulance_phone)
        pk = response.json()["id"]
        self.assertEqual(self.post("/v2/ambulance/requests", self.body).json()["id"], pk)
        self.assertEqual(Notice.objects.filter(recipient=self.operator).count(), 1)
        self.assertEqual(self.client.get("/v2/ambulance/requests").status_code, 403)
        self.client.force_login(self.outside)
        self.assertEqual(self.client.get("/v2/ambulance/requests").json(), [])
        route = f"/v2/ambulance/requests/{pk}/decision"
        self.assertEqual(self.post(route, {"action": "acknowledged"}).status_code, 404)
        self.client.force_login(self.operator)
        self.assertEqual(self.client.get("/v2/ambulance/requests").json()[0]["name"], "Synthetic Patient")
        self.assertEqual(self.post(route, {"action": "acknowledged"}).status_code, 204)
        self.assertEqual(self.post(route, {"action": "completed"}).status_code, 204)
        self.assertIsNone(AmbulanceRequest.objects.get(pk=pk).latitude)
        self.assertEqual(self.client.get("/v2/ambulance/requests").json(), [])

    def test_admin_page_is_role_restricted(self):
        self.client.force_login(self.patient)
        self.assertEqual(self.client.get("/portal/admin/hospitals").status_code, 403)
        admin = Account.objects.create_user("fixture-admin", role="admin")
        self.client.force_login(admin)
        self.assertEqual(self.client.get("/portal/admin/hospitals").status_code, 200)
        self.assertEqual(self.client.post("/portal/admin/hospitals", {
            "action": "approve", "hospital": str(self.hospital.pk)}).status_code, 403)

    def test_list_only_same_governorate_and_approved(self):
        self.client.force_login(self.patient)
        response = self.client.get("/v2/ambulance/hospitals")
        self.assertEqual(response.status_code, 200)
        self.assertEqual([row["account_id"] for row in response.json()], [str(self.outside.pk)])
        self.assertNotIn("ambulance_phone", response.json()[0])
        self.outside.governorate = "Other"
        self.outside.save(update_fields=["governorate"])
        self.assertEqual(self.client.get("/v2/ambulance/hospitals").json(), [])
        self.client.force_login(self.operator)
        self.assertEqual(self.client.get("/v2/ambulance/hospitals").status_code, 403)

    def test_ambulance_phone_formats(self):
        field = HospitalForm().fields["phone"]
        from django.core.exceptions import ValidationError
        for phone in ("1", "12345", "021234567", "07000000000", "+9647000000000", "123456789012345"):
            with self.subTest(phone=phone):
                self.assertEqual(field.clean(phone), phone)
        for phone in ("", "+", "tel:123", "123#", "123;45", "12 34", "++123", "1234567890123456"):
            with self.subTest(phone=phone), self.assertRaises(ValidationError):
                field.clean(phone)

    def test_admin_creates_approves_and_suspends_hospital(self):
        admin = Account.objects.create_user("fixture-hospital-admin", role="admin")
        self.client.force_login(admin)
        route="/portal/admin/hospitals"
        data={"action":"create", "name":"Fixture hospital", "email":"dispatch@fixture.invalid",
              "password":"FixtureA1!" + token_urlsafe(24), "governorate":"Najaf", "phone":"12345"}
        self.assertEqual(self.client.post(route, {**data,"phone":"invalid"}).status_code, 200)
        self.assertEqual(self.client.post(route, data).status_code, 302)
        self.assertEqual(self.client.post(route, data).status_code, 200)
        hospital = HospitalProfile.objects.get(account__email=data["email"])
        self.assertEqual(hospital.ambulance_phone, data["phone"])
        self.assertFalse(hospital.approved)
        self.assertFalse(hospital.account.is_active)
        self.assertEqual(self.client.post(route, {"action":"approve","hospital":hospital.pk,
                                                  "verified":"yes"}).status_code,302)
        hospital.refresh_from_db()
        self.assertTrue(hospital.approved)
        self.assertTrue(hospital.account.is_active)
        self.assertEqual(self.client.post(route, {"action":"suspend","hospital":hospital.pk}).status_code,302)
        hospital.refresh_from_db()
        self.assertFalse(hospital.approved)
        self.assertFalse(hospital.account.is_active)
        self.assertEqual(self.client.post(route, {"action":"unknown"}).status_code,403)

    def test_delegated_admin_requires_hospital_scope(self):
        owner = Account.objects.create_user("fixture-owner", role="admin")
        delegated = Account.objects.create_user("fixture-delegated", role="admin")
        delegation = Delegation.objects.create(account=delegated, creator=owner, permissions=["home"])
        self.client.force_login(delegated)
        self.assertEqual(self.client.get("/portal/admin/hospitals").status_code,403)
        delegation.permissions=["hospital"]
        delegation.save(update_fields=["permissions"])
        self.assertEqual(self.client.get("/portal/admin/hospitals").status_code,200)

    def test_expired_requests_removed_only_after_retention_period(self):
        row = AmbulanceRequest.objects.create(hospital=self.hospital, patient=self.patient,
            name="Fixture", latitude=32, longitude=44)
        fresh = AmbulanceRequest.objects.create(hospital=self.hospital, patient=self.patient,
            name="Fixture", latitude=32, longitude=44)
        AmbulanceRequest.objects.filter(pk=row.pk).update(created_at=timezone.now()-timedelta(hours=25))
        clear_expired_ambulance_requests.run()
        self.assertFalse(AmbulanceRequest.objects.filter(pk=row.pk).exists())
        self.assertTrue(AmbulanceRequest.objects.filter(pk=fresh.pk).exists())
