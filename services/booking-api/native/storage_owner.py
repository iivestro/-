"""Validate and propagate optional S3 bucket owner binding without inventing an AWS account ID."""

import os
import re
from urllib.parse import urlsplit


def bucket_owner_parameters(endpoint):
    owner = os.environ.get("S3_EXPECTED_BUCKET_OWNER", "")
    if owner:
        if not re.fullmatch(r"[0-9]{12}", owner):
            raise ValueError("S3_EXPECTED_BUCKET_OWNER must be a 12-digit AWS account ID")
        return {"ExpectedBucketOwner": owner}
    host = (urlsplit(endpoint).hostname or "").lower() if endpoint else ""
    if (
        not host
        or host in ("amazonaws.com", "amazonaws.com.cn")
        or host.endswith((".amazonaws.com", ".amazonaws.com.cn"))
    ):
        raise ValueError("AWS S3 requires S3_EXPECTED_BUCKET_OWNER")
    # A private S3-compatible service can have no AWS account number.
    # The production settings separately require a configured HTTPS endpoint.
    return {}
