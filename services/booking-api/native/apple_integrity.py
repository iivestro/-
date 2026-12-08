"""App Attest assertion primitives, not an authorization gate.

A caller must first validate Apple's attestation chain and receipt, bind the
attested public key to a single account/app/device, decode CBOR strictly and
supply the counter from a locked database row. No HTTP route calls this yet.
"""

import hashlib
import hmac
import re

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, utils

from .device_integrity import IntegrityDenied, PACKAGES, valid_digest


def relying_party_hash(app_id_prefix, app_id):
    if (
        not isinstance(app_id_prefix, str)
        or not re.fullmatch(r"[A-Z0-9]{10}", app_id_prefix)
        or app_id not in PACKAGES
    ):
        raise IntegrityDenied("Invalid Apple application identity")
    return hashlib.sha256((app_id_prefix + "." + app_id).encode("ascii")).digest()


def verify_assertion_signature(
    *,
    public_key_der,
    authenticator_data,
    signature,
    challenge,
    expected_challenge,
    app_id_prefix,
    app_id,
    previous_counter,
):
    """Validate the signature and core authenticator fields of a decoded assertion.

    This intentionally accepts only the fixed 37-byte authenticator layout.
    Newer extension-bearing assertions require validation of their CBOR fields
    before activation. Return the next counter; it must be persisted atomically.
    """
    if (
        not valid_digest(challenge)
        or not valid_digest(expected_challenge)
        or not hmac.compare_digest(challenge, expected_challenge)
        or not isinstance(authenticator_data, bytes)
        or len(authenticator_data) != 37
        or not isinstance(signature, bytes)
        or not 8 <= len(signature) <= 80
        or not isinstance(public_key_der, bytes)
        or not 1 <= len(public_key_der) <= 512
        or type(previous_counter) is not int
        or not 0 <= previous_counter < 2**32
    ):
        raise IntegrityDenied("Invalid Apple assertion")
    if not hmac.compare_digest(authenticator_data[:32], relying_party_hash(app_id_prefix, app_id)):
        raise IntegrityDenied("Wrong Apple application identity")
    # Do not accept attested-credential data or extension flags in this fixed layout.
    if authenticator_data[32] & 0xC0:
        raise IntegrityDenied("Unsupported Apple assertion layout")
    counter = int.from_bytes(authenticator_data[33:37], "big")
    if counter <= previous_counter:
        raise IntegrityDenied("Apple assertion counter did not advance")
    nonce = hashlib.sha256(
        authenticator_data + hashlib.sha256(challenge.encode("ascii")).digest()
    ).digest()
    try:
        key = serialization.load_der_public_key(public_key_der)
        if not isinstance(key, ec.EllipticCurvePublicKey):
            raise IntegrityDenied("Invalid Apple public key")
        if not isinstance(key.curve, ec.SECP256R1):
            raise IntegrityDenied("Invalid Apple public key")
        key.verify(signature, nonce, ec.ECDSA(utils.Prehashed(hashes.SHA256())))
    except (InvalidSignature, ValueError, TypeError) as exc:
        raise IntegrityDenied("Apple assertion signature denied") from exc
    return counter
