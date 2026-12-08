"""Provision the fixed, disposable staging bucket before starting the API."""

import os
import time

import boto3
from botocore.exceptions import ClientError, EndpointConnectionError

from .storage_owner import bucket_owner_parameters

MAX_ATTEMPTS = 30


def _ensure_versioned_bucket(client, bucket, owner):
    try:
        client.head_bucket(Bucket=bucket, **owner)
    except ClientError as exc:
        if exc.response["ResponseMetadata"]["HTTPStatusCode"] != 404:
            raise
        client.create_bucket(Bucket=bucket)
    client.put_bucket_versioning(
        Bucket=bucket, VersioningConfiguration={"Status": "Enabled"}, **owner
    )


def initialize():
    bucket = os.environ["S3_BUCKET"]
    if bucket != "hader-stage-medical":
        raise ValueError("staging bucket required")
    endpoint = os.environ["S3_ENDPOINT"]
    owner = bucket_owner_parameters(endpoint)
    client = boto3.client("s3", endpoint_url=endpoint)
    for attempt in range(MAX_ATTEMPTS):
        try:
            _ensure_versioned_bucket(client, bucket, owner)
            return
        except EndpointConnectionError:
            if attempt == MAX_ATTEMPTS - 1:
                raise
            time.sleep(1)


if __name__ == "__main__":
    initialize()
