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
