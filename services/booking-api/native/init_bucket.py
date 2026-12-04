"""Provision the fixed, disposable staging bucket before starting the API."""
import os
import time
import boto3
from botocore.exceptions import ClientError, EndpointConnectionError


def initialize():
    bucket = os.environ["S3_BUCKET"]
    if bucket != "hader-stage-medical":
        raise ValueError("staging bucket required")
    client = boto3.client("s3", endpoint_url=os.environ["S3_ENDPOINT"])
    for attempt in range(30):
        try:
            try:
                client.head_bucket(Bucket=bucket)
            except ClientError as exc:
                if exc.response["ResponseMetadata"]["HTTPStatusCode"] != 404:
                    raise
                client.create_bucket(Bucket=bucket)
            client.put_bucket_versioning(Bucket=bucket, VersioningConfiguration={"Status": "Enabled"})
            return
        except EndpointConnectionError:
            if attempt == 29:
                raise
            time.sleep(1)


if __name__ == "__main__":
    initialize()
