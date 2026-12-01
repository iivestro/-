from django.test import Client, TestCase
from django.urls import resolve
from .models import Account
from .operations import OPERATIONS


class ExplicitServiceRoutesTests(TestCase):
    def test_every_route_has_one_operation(self):
        routes = [["/v1/representatives/slots/create","rep_slot"],["/v1/representatives/slots/list","rep_directory"],["/v1/representatives/visits/create","rep_book"],["/v1/representatives/visits/list","rep_list"],["/v1/representatives/visits/decision","rep_decide"],["/v1/home-services/directory","home_directory"],["/v1/home-services/requests/create","home_create"],["/v1/home-services/requests/list","home_list"],["/v1/home-services/requests/decision","home_decide"],["/v1/emergency/chats/create","chat_create"],["/v1/emergency/chats/list","chat_list"],["/v1/emergency/chats/claim","chat_claim"],["/v1/emergency/messages/send","chat_send"],["/v1/emergency/messages/list","chat_read"],["/v1/emergency/chats/close","chat_close"],["/v1/admin/accounts/list","admin_list"],["/v1/admin/accounts/approval","admin_approve"]]
        self.assertEqual({a for _,a in routes},set(OPERATIONS))
        for url,action in routes:
            self.assertEqual(resolve(url).url_name,action)
            self.assertEqual(self.client.post(url,{},content_type="application/json").status_code,401)

    def test_no_cross_role_or_action_override(self):
        patient=Account.objects.create_user(username="route-test-patient",role="patient",approval_status="approved")
        client=Client(enforce_csrf_checks=True)
        client.force_login(patient)
        token=client.get("/v1/auth/csrf",secure=True).json()["csrfToken"]
        def post(url,data):
            return client.post(url,data,content_type="application/json",secure=True,HTTP_X_CSRFTOKEN=token,HTTP_ORIGIN="https://testserver")
        self.assertEqual(post("/v1/admin/accounts/list",{"page":0}).status_code,403)
        self.assertEqual(post("/v1/home-services/directory",{"page":0}).status_code,200)
        self.assertEqual(post("/v1/home-services/directory",{"action":"admin_list","data":{"page":0}}).status_code,400)
