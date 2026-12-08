from django.test import SimpleTestCase
from django.urls import get_resolver


class OpenApiTests(SimpleTestCase):
    def test_routes_and_method_specific_contracts(self):
        response = self.client.get("/openapi.json")
        self.assertEqual(response.status_code, 200)
        spec = response.json()
        routes = spec["paths"]
        self.assertEqual(
            len(routes),
            sum(
                str(p.pattern).startswith(("v2/", "functions/", "health", "ready"))
                for p in get_resolver().url_patterns
            ),
        )
        operations = [op["operationId"] for item in routes.values() for op in item.values()]
        self.assertEqual(len(operations), len(set(operations)))
        self.assertEqual(set(routes["/v2/home/requests/{pk}/files/{document}"]), {"get"})
        upload = routes["/v2/medical/records"]["post"]["requestBody"]["content"][
            "multipart/form-data"
        ]
        self.assertEqual(upload["schema"]["properties"]["file"]["format"], "binary")
        self.assertFalse(
            any("/emergency/" in path or path == "/functions/v1/emergency-chat" for path in routes)
        )
        self.assertNotIn("chatToken", spec["components"]["securitySchemes"])
        self.assertEqual(routes["/v2/medical/history"]["get"]["security"], [{"sessionCookie": []}])
        self.assertIn(
            "password",
            routes["/v2/patients"]["post"]["requestBody"]["content"]["application/json"]["schema"][
                "required"
            ],
        )
