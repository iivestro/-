from django.test import SimpleTestCase


class VisitPortalTests(SimpleTestCase):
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
