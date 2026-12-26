from django.core.cache import cache
from django.test import TestCase, override_settings
from .models import Account, AmbulanceRequest, HospitalProfile, Notice


@override_settings(HADER_MOBILE_ADMIN_ONLY=True)
class AmbulanceTests(TestCase):
    def setUp(self):
        cache.clear()
        self.patient = Account.objects.create_user("fixture-patient", governorate="Najaf")
        self.operator = Account.objects.create_user("fixture-hospital", role="hospital", governorate="Najaf")
        self.outside = Account.objects.create_user("fixture-other-hospital", role="hospital", governorate="Najaf")
        self.hospital = HospitalProfile.objects.create(account=self.operator, ambulance_phone="07000000000")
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
