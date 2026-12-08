from secrets import token_urlsafe
from copy import deepcopy
from unittest.mock import Mock, patch

from django.core.cache import cache
from django.test import Client, SimpleTestCase, TestCase, override_settings

from .device_integrity import (
    IntegrityDenied,
    IntegrityUnavailable,
    consume_challenge,
    digest,
    issue_challenge,
    validate_play_verdict,
    verify_google_play,
)

from .models import Account

_FIXTURE_CREDENTIAL_1 = "FixtureA1!" + token_urlsafe(24)
_FIXTURE_CREDENTIAL_2 = "FixtureA1!" + token_urlsafe(24)
_FIXTURE_CREDENTIAL_3 = "FixtureA1!" + token_urlsafe(24)
_FIXTURE_CREDENTIAL_4 = "FixtureA1!" + token_urlsafe(24)

PACKAGE = "com.hader.patient"
SIGNING = digest("synthetic signing identity")
REQUEST = digest("synthetic operation")
NOW = 1800000000000


def verdict():
    return {
        "tokenPayloadExternal": {
            "requestDetails": {
                "requestPackageName": PACKAGE,
                "requestHash": REQUEST,
                "timestampMillis": str(NOW),
            },
            "appIntegrity": {
                "appRecognitionVerdict": "PLAY_RECOGNIZED",
                "packageName": PACKAGE,
                "certificateSha256Digest": [SIGNING],
            },
            "deviceIntegrity": {"deviceRecognitionVerdict": ["MEETS_DEVICE_INTEGRITY"]},
            "accountDetails": {"appLicensingVerdict": "LICENSED"},
        }
    }


@override_settings(
    CACHES={
        "default": {
            "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
            "LOCATION": "device-integrity-tests",
        }
    }
)
class IntegrityTests(SimpleTestCase):
    def setUp(self):
        cache.clear()

    def test_challenge_unique_bound_and_consumed_once(self):
        scope = ("account", "session", PACKAGE, "android-check", REQUEST)
        challenge = issue_challenge(*scope)
        other = issue_challenge(*scope)
        self.assertNotEqual(challenge.nonce, other.nonce)
        for index, value in enumerate(
            ("another", "another", "com.hader.pro", "apple-attest", SIGNING)
        ):
            changed = list(scope)
            changed[index] = value
            with self.assertRaises(IntegrityDenied):
                consume_challenge(challenge.nonce, *changed)
        self.assertEqual(consume_challenge(challenge.nonce, *scope), challenge.request_hash)
        with self.assertRaises(IntegrityDenied):
            consume_challenge(challenge.nonce, *scope)

    def test_expired_or_unissued_challenge_denied(self):
        with self.assertRaises(IntegrityDenied):
            consume_challenge(REQUEST, "account", "session", PACKAGE, "android-check", REQUEST)

    def test_valid_google_verdict_and_no_missing_signing_identity(self):
        self.assertTrue(validate_play_verdict(verdict(), PACKAGE, REQUEST, [SIGNING], NOW))
        with self.assertRaises(IntegrityUnavailable):
            validate_play_verdict(verdict(), PACKAGE, REQUEST, [], NOW)

    def test_bad_package_request_replay_window_signature_and_device_denied(self):
        cases = [
            ("requestDetails", "requestPackageName", "com.hader.pro"),
            ("requestDetails", "requestHash", SIGNING),
            ("requestDetails", "timestampMillis", str(NOW - 121000)),
            ("requestDetails", "timestampMillis", str(NOW + 6000)),
            ("appIntegrity", "appRecognitionVerdict", "UNRECOGNIZED_VERSION"),
            ("appIntegrity", "packageName", "com.hader.pro"),
            ("appIntegrity", "certificateSha256Digest", [REQUEST]),
            ("appIntegrity", "certificateSha256Digest", [SIGNING, REQUEST]),
            ("deviceIntegrity", "deviceRecognitionVerdict", ["MEETS_BASIC_INTEGRITY"]),
            ("deviceIntegrity", "deviceRecognitionVerdict", []),
            ("accountDetails", "appLicensingVerdict", "UNLICENSED"),
        ]
        for section, key, value in cases:
            with self.subTest(section=section, key=key, value=value):
                result = deepcopy(verdict())
                result["tokenPayloadExternal"][section][key] = value
                with self.assertRaises(IntegrityDenied):
                    validate_play_verdict(result, PACKAGE, REQUEST, [SIGNING], NOW)
        with self.assertRaises(IntegrityDenied):
            validate_play_verdict({"verified": True}, PACKAGE, REQUEST, [SIGNING], NOW)

    @patch("native.device_integrity._oauth_assertion", return_value="synthetic-assertion")
    @patch("native.device_integrity.requests.post")
    @patch("native.device_integrity.time.time", return_value=NOW / 1000)
    def test_only_google_decode_response_is_trusted(self, clock, post, assertion):
        oauth = Mock(status_code=200)
        oauth.json.return_value = {"access_token": _FIXTURE_CREDENTIAL_1}
        decoded = Mock(status_code=200)
        decoded.json.return_value = verdict()
        post.side_effect = [oauth, decoded]
        self.assertTrue(verify_google_play(_FIXTURE_CREDENTIAL_2, PACKAGE, REQUEST, [SIGNING], {}))
        self.assertEqual(post.call_args_list[0].args[0], "https://oauth2.googleapis.com/token")
        self.assertEqual(
            post.call_args_list[1].args[0],
            "https://playintegrity.googleapis.com/v1/com.hader.patient:decodeIntegrityToken",
        )
        self.assertFalse(post.call_args_list[0].kwargs["allow_redirects"])
        self.assertFalse(post.call_args_list[1].kwargs["allow_redirects"])
        self.assertEqual(
            post.call_args_list[1].kwargs["json"], {"integrity_token": _FIXTURE_CREDENTIAL_2}
        )

    @patch("native.device_integrity._oauth_assertion", return_value="synthetic-assertion")
    @patch("native.device_integrity.requests.post")
    def test_provider_failure_never_accepts_verdict(self, post, assertion):
        post.return_value = Mock(status_code=503)
        with self.assertRaises(IntegrityUnavailable):
            verify_google_play(_FIXTURE_CREDENTIAL_2, PACKAGE, REQUEST, [SIGNING], {})


@override_settings(HADER_MOBILE_ADMIN_ONLY=True)
class PlayIntegrityEndpointTests(TestCase):
    def setUp(self):
        cache.clear()
        self.patient = Account.objects.create_user(
            "integrity@surface.invalid", role="patient", password=_FIXTURE_CREDENTIAL_3
        )
        self.client = Client(enforce_csrf_checks=True)
        self.client.force_login(self.patient)
        self.client.get("/v2/session", secure=True)
        self.csrf = self.client.cookies["csrftoken"].value

    def submit(self, route, data, csrf=True):
        return self.client.post(
            "/v2/integrity/play/" + route,
            data,
            content_type="application/json",
            secure=True,
            HTTP_ORIGIN="https://testserver",
            **({"HTTP_X_CSRFTOKEN": self.csrf} if csrf else {}),
        )

    @override_settings(HADER_PLAY_INTEGRITY_ENABLED=False)
    def test_disabled_route_and_csrf(self):
        self.assertEqual(self.submit("challenge", {"app_id": PACKAGE}).status_code, 404)
        self.assertEqual(self.submit("challenge", {"app_id": PACKAGE}, csrf=False).status_code, 403)

    @patch("native.integrity_api.configuration", return_value=({}, {PACKAGE: [SIGNING]}))
    @patch("native.integrity_api.verify_google_play", return_value=True)
    def test_verified_result_is_session_bound_and_single_use(self, verify, config):
        self.assertEqual(self.submit("challenge", {"app_id": "com.hader.pro"}).status_code, 403)
        challenge = self.submit("challenge", {"app_id": PACKAGE})
        self.assertEqual(challenge.status_code, 200)
        body = {
            "app_id": PACKAGE,
            "nonce": challenge.json()["nonce"],
            "token": _FIXTURE_CREDENTIAL_4,
        }
        response = self.submit("verify", body)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"verified": True})
        self.assertEqual(verify.call_args.args[2], challenge.json()["request_hash"])
        self.assertEqual(self.submit("verify", body).status_code, 403)
        self.assertEqual(verify.call_count, 1)
        self.assertNotIn("integrity_verified", self.client.session)
