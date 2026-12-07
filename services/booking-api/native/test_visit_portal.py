from html.parser import HTMLParser
import re

from django.core.cache import cache
from django.test import SimpleTestCase, TestCase

from .models import Account


class ScriptInventory(HTMLParser):
    def __init__(self):
        super().__init__()
        self.scripts = []

    def handle_starttag(self, tag, attrs):
        if tag == "script":
            self.scripts.append(dict(attrs))


class VisitPortalTests(SimpleTestCase):
    def test_nonce_report_only_csp_for_trusted_portal_scripts(self):
        nonces = set()
        for path in ("/visit-services.html", "/home-services.html", "/home-provider.html",
                     "/representatives.html", "/representative.html", "/notifications.html", "/notifications.html"):
            with self.subTest(path=path):
                response = self.client.get(path, secure=True)
                self.assertEqual(response.status_code, 200)
                policy = response["Content-Security-Policy-Report-Only"]
                match = re.search(r"script-src 'nonce-([A-Za-z0-9_-]{43})';", policy)
                self.assertIsNotNone(match)
                nonce = match[1]
                self.assertNotIn(nonce, nonces)
                nonces.add(nonce)
                self.assertIn("script-src-attr 'none'", policy)
                self.assertIn("object-src 'none'", policy)
                self.assertNotIn("'unsafe-eval'", policy)
                self.assertIn("script-src 'self'", response["Content-Security-Policy"])
                self.assertIn("no-store", response["Cache-Control"])
                inventory = ScriptInventory()
                inventory.feed(response.content.decode())
                self.assertTrue(inventory.scripts)
                for script in inventory.scripts:
                    self.assertEqual(script.get("nonce"), nonce)
                    self.assertTrue(script.get("src", "").startswith("/visit-assets/"))
        landing = self.client.get("/", secure=True)
        self.assertIn("script-src 'none'", landing["Content-Security-Policy"])
        self.assertNotIn("Content-Security-Policy-Report-Only", landing)

    def test_original_landing_and_every_public_portal_share_native_origin(self):
        for path in ("/", "/index.html"):
            response = self.client.get(path, secure=True)
            self.assertContains(response, 'class="portal-grid"')
            self.assertContains(response, 'data-hader-engine="django"')
            self.assertContains(response, "/visit-assets/index-1.css")
            self.assertContains(response, "/visit-assets/hader-theme.css")
            self.assertNotContains(response, "balsam-demo/")
            self.assertNotContains(response, "<script")
            self.assertIn("script-src 'none'", response["Content-Security-Policy"])
            for alias in ("patients.html", "doctor.html", "medical-center.html", "home-provider.html",
                          "representatives.html"):
                self.assertContains(response, f'href="{alias}"')
            for alias in ("emergency.html", "emergency-chat.html"):
                self.assertNotContains(response, f'href="{alias}"')
        for alias in ("patients.html", "doctor.html", "medical-center.html", "admin.html",
                      "home-provider.html", "emergency.html", "emergency-chat.html", "representatives.html"):
            page = self.client.get("/" + alias, secure=True)
            self.assertContains(page, 'data-hader-engine="django"')
            self.assertNotContains(page, "supabase-config")
            self.assertNotContains(page, "@supabase/supabase-js")
        for name in ("index-1.css", "hader-theme.css", "atelier.css", "hader-unified.css", "hader-logo.webp"):
            asset = self.client.get("/visit-assets/" + name, secure=True)
            self.assertEqual(asset.status_code, 200)
            asset.close()
        for path in ("/assets/js/supabase-config.js", "/assets/js/api/service-gateway.js",
                     "/visit-assets/supabase-config.js", "/visit-assets/service-gateway.js"):
            self.assertEqual(self.client.get(path, secure=True).status_code, 404)


    def test_retired_emergency_pages_are_script_free(self):
        for path in ("/emergency.html", "/emergency-chat.html"):
            with self.subTest(path=path):
                response = self.client.get(path, secure=True)
                self.assertContains(response, "تم إيقاف خدمة طبيب الطوارئ نهائياً")
                self.assertIn("script-src 'none'", response["Content-Security-Policy"])
                self.assertNotIn("Content-Security-Policy-Report-Only", response)
                self.assertIn("no-store", response["Cache-Control"])
                self.assertNotContains(response, "<form")
                self.assertNotContains(response, "<input")
                self.assertNotContains(response, "<textarea")
                inventory = ScriptInventory()
                inventory.feed(response.content.decode())
                self.assertEqual(inventory.scripts, [])

    def test_original_page_uses_local_assets_without_legacy_sdk(self):
        response = self.client.get("/visit-services.html")
        self.assertContains(response, 'data-hader-engine="django"')
        self.assertContains(response, 'href="/visit-assets/visit-services-1.css"')
        self.assertContains(response, 'src="/visit-assets/visit-services-inline-01.js"')
        self.assertNotContains(response, "supabase")
        self.assertNotContains(response, "service-gateway")
        self.assertIn("connect-src 'self'", response["Content-Security-Policy"])
        for name in ("visit-services-1.css", "native-session.js", "hader-logo.webp"):
            asset = self.client.get("/visit-assets/" + name)
            self.assertEqual(asset.status_code, 200)
            self.assertEqual(asset["X-Content-Type-Options"], "nosniff")
            asset.close()
        self.assertEqual(self.client.get("/visit-assets/supabase-config.js").status_code, 404)

    def test_independent_service_pages_exclude_legacy_dynamic_gateway(self):
        for path in ("/visit-services.html", "/home-services.html", "/home-provider.html",
                     "/representatives.html", "/representative.html", "/emergency.html",
                     "/emergency-chat.html", "/notifications.html"):
            with self.subTest(path=path):
                response = self.client.get(path)
                self.assertContains(response, 'data-hader-engine="django"')
                self.assertNotContains(response, "service-gateway")
                self.assertNotContains(response, "supabase-config")
                self.assertNotContains(response, "cdn.jsdelivr.net/npm/@supabase")
                self.assertIn("connect-src 'self'", response["Content-Security-Policy"])
        for path in ("/visit-assets/service-gateway.js", "/visit-assets/supabase-config.js",
                     "/rpc/arbitrary", "/v2/rpc/arbitrary", "/rest/v1/rpc/arbitrary"):
            self.assertEqual(self.client.get(path).status_code, 404)


class ExplicitServiceRouteTests(TestCase):
    def setUp(self):
        cache.clear()
        self.accounts = {role: Account.objects.create_user("route-fixture-" + role, role=role)
                         for role in ("patient", "doctor", "representative", "home_service_provider", "admin")}

    def test_explicit_native_routes_replace_dynamic_service_gateway(self):
        patient = self.accounts["patient"]
        admin_routes = ("/v2/admin/locations", "/v2/admin/representatives",
                        f"/v2/admin/profiles/{patient.pk}/phone")
        routes_by_role = {
            "patient": ("/v2/home/providers", "/v2/home/requests", "/v2/queue", "/v2/notifications",
                        "/v2/support", "/v2/bookings/reminders", "/v2/medical/history"),
            "doctor": ("/v2/representatives/slots", "/v2/representatives/visits", "/v2/queue"),
            "representative": ("/v2/representatives/slots", "/v2/representatives/visits"),
            "home_service_provider": ("/v2/home/requests",),
            "admin": admin_routes,
        }
        for role, paths in routes_by_role.items():
            self.client.force_login(self.accounts[role])
            for path in paths:
                with self.subTest(role=role, path=path):
                    self.assertEqual(self.client.get(path).status_code, 200)
            self.assertEqual(self.client.get("/v2/rpc/arbitrary").status_code, 404)
            if role != "admin":
                for path in admin_routes:
                    self.assertEqual(self.client.get(path).status_code, 403)
        self.client.force_login(patient)
        self.assertEqual(self.client.post("/v2/providers/nearby", {"latitude": 32, "longitude": 44},
                                          content_type="application/json").status_code, 200)
        self.assertEqual(self.client.post("/v2/representatives/slots", {"starts": "09:00", "ends": "10:00",
                                          "capacity": 2}, content_type="application/json").status_code, 403)
        self.client.logout()
        for path in routes_by_role["patient"]:
            self.assertEqual(self.client.get(path).status_code, 403)
