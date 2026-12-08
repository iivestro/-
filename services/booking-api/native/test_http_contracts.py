from datetime import timedelta
from io import BytesIO
from types import SimpleNamespace

from django.http import HttpResponse
from django.test import RequestFactory, SimpleTestCase, override_settings
from django.utils.timezone import localdate
from rest_framework.exceptions import ParseError
from rest_framework.request import Request

from .http import ObjectParser, PrivateAPIResponses
from .permissions import CurrentMembership


class HttpContractsTests(SimpleTestCase):
    def setUp(self):
        self.factory = RequestFactory()

    def test_json_parser_accepts_objects_only(self):
        parser = ObjectParser()
        self.assertEqual(parser.parse(BytesIO(b'{"value": 1}')), {"value": 1})
        for body in (b"[]", b"null", b"1", b'"fixture"'):
            with self.subTest(body=body), self.assertRaises(ParseError):
                parser.parse(BytesIO(body))

    @override_settings(HADER_MOBILE_ADMIN_ONLY=False)
    def test_api_responses_are_private_even_on_error(self):
        for path in ("/v2/session", "/v2/medical/history", "/functions/v1/emergency-chat"):
            with self.subTest(path=path):
                response = PrivateAPIResponses(lambda _request: HttpResponse(status=403))(
                    self.factory.get(path)
                )
                self.assertEqual(response["Cache-Control"], "private, no-store")
                self.assertEqual(response["Pragma"], "no-cache")
                self.assertEqual(response["X-Content-Type-Options"], "nosniff")

    @override_settings(HADER_MOBILE_ADMIN_ONLY=True)
    def test_admin_middleware_preserves_view_csp_and_sets_security_headers(self):
        csp = "default-src 'none'; frame-ancestors 'none'"
        response = PrivateAPIResponses(
            lambda _request: HttpResponse(headers={"Content-Security-Policy": csp})
        )(self.factory.get("/admin/"))
        self.assertEqual(response["Content-Security-Policy"], csp)
        self.assertEqual(response["X-Frame-Options"], "DENY")
        self.assertEqual(response["Cross-Origin-Resource-Policy"], "same-origin")
        self.assertIn("camera=()", response["Permissions-Policy"])

    def test_membership_boundary_and_anonymous_denial(self):
        today = localdate()
        permission = CurrentMembership()
        request = Request(self.factory.get("/v2/session"))
        request.user = SimpleNamespace(is_authenticated=False)
        self.assertFalse(permission.has_permission(request, None))
        request.user = SimpleNamespace(is_authenticated=True)
        self.assertTrue(permission.has_permission(request, None))
        for starts, ends, expected in (
            (today, today, True),
            (today - timedelta(days=1), today - timedelta(days=1), False),
            (today + timedelta(days=1), today + timedelta(days=2), False),
        ):
            with self.subTest(starts=starts, ends=ends):
                request.user.membership = SimpleNamespace(starts=starts, ends=ends)
                self.assertEqual(permission.has_permission(request, None), expected)
