import hashlib
from django.test import SimpleTestCase
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, utils
from .apple_integrity import relying_party_hash, verify_assertion_signature
from .device_integrity import IntegrityDenied, digest


class AppleAssertionTests(SimpleTestCase):
    def test_signature_challenge_identity_and_counter(self):
        # This synthetic key exercises the P-256 format required by the App Attest verifier.
        # nosemgrep: python.cryptography.security.insufficient-ec-key-size.insufficient-ec-key-size
        key = ec.generate_private_key(ec.SECP256R1())
        challenge = digest("synthetic Apple challenge")
        prefix, app = "ABCDE12345", "com.hader.patient"
        auth = relying_party_hash(prefix, app) + b"\x00" + (1).to_bytes(4, "big")
        nonce = hashlib.sha256(auth + hashlib.sha256(challenge.encode("ascii")).digest()).digest()
        data = dict(public_key_der=key.public_key().public_bytes(
            serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo),
            authenticator_data=auth, signature=key.sign(nonce, ec.ECDSA(utils.Prehashed(hashes.SHA256()))),
            challenge=challenge, expected_challenge=challenge, app_id_prefix=prefix, app_id=app, previous_counter=0)
        self.assertEqual(verify_assertion_signature(**data), 1)
        for change in ({"previous_counter":1}, {"app_id":"com.hader.pro"},
                       {"expected_challenge":digest("other challenge")},
                       {"authenticator_data":auth+b"x"},
                       {"signature":data["signature"][:-1]+bytes([data["signature"][-1]^1])}):
            with self.subTest(change=list(change)):
                with self.assertRaises(IntegrityDenied):
                    verify_assertion_signature(**{**data, **change})
