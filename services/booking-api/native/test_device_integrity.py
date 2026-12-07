from copy import deepcopy
from unittest.mock import Mock, patch

from django.core.cache import cache
from django.test import SimpleTestCase, override_settings

from .device_integrity import (
    IntegrityDenied, IntegrityUnavailable, consume_challenge, digest,
    issue_challenge, validate_play_verdict, verify_google_play,
)

PACKAGE = "com.hader.patient"
SIGNING = digest("synthetic signing identity")
REQUEST = digest("synthetic operation")
NOW = 1800000000000


def verdict():
    return {"tokenPayloadExternal": {
        "requestDetails": {"requestPackageName": PACKAGE, "requestHash": REQUEST,
                           "timestampMillis": str(NOW)},
        "appIntegrity": {"appRecognitionVerdict": "PLAY_RECOGNIZED", "packageName": PACKAGE,
                         "certificateSha256Digest": [SIGNING]},
        "deviceIntegrity": {"deviceRecognitionVerdict": ["MEETS_DEVICE_INTEGRITY"]},
        "accountDetails": {"appLicensingVerdict": "LICENSED"},
    }}


@override_settings(CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache",
                                       "LOCATION": "device-integrity-tests"}})
class IntegrityTests(SimpleTestCase):
    def setUp(self):
        cache.clear()

    def test_challenge_unique_bound_and_consumed_once(self):
        scope = ("account", "session", PACKAGE, "android-check", REQUEST)
        challenge = issue_challenge(*scope)
        other = issue_challenge(*scope)
        self.assertNotEqual(challenge.nonce, other.nonce)
        for index, value in enumerate(("another", "another", "com.hader.pro", "apple-attest", SIGNING)):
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
        oauth.json.return_value = {"access_token": "synthetic-access"}
        decoded = Mock(status_code=200)
        decoded.json.return_value = verdict()
        post.side_effect = [oauth, decoded]
        self.assertTrue(verify_google_play("synthetic-token", PACKAGE, REQUEST, [SIGNING], {}))
        self.assertEqual(post.call_args_list[0].args[0], "https://oauth2.googleapis.com/token")
        self.assertEqual(post.call_args_list[1].args[0],
                         "https://playintegrity.googleapis.com/v1/com.hader.patient:decodeIntegrityToken")
        self.assertFalse(post.call_args_list[0].kwargs["allow_redirects"])
        self.assertFalse(post.call_args_list[1].kwargs["allow_redirects"])
        self.assertEqual(post.call_args_list[1].kwargs["json"], {"integrity_token": "synthetic-token"})

    @patch("native.device_integrity._oauth_assertion", return_value="synthetic-assertion")
    @patch("native.device_integrity.requests.post")
    def test_provider_failure_never_accepts_verdict(self, post, assertion):
        post.return_value = Mock(status_code=503)
        with self.assertRaises(IntegrityUnavailable):
            verify_google_play("synthetic-token", PACKAGE, REQUEST, [SIGNING], {})
