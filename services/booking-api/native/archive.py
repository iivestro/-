"""Stream immutable medical objects to an offline tar. Restore only into disposable staging."""

import argparse
import os
import re
import sys
import tarfile
from uuid import UUID

import boto3
from botocore.exceptions import ClientError

from .storage_owner import bucket_owner_parameters

MAX_RECORD_BYTES = 10 * 1024 * 1024


def _valid_medical_key(key):
    parts = key.split("/")
    return len(parts) == 2 and all(str(UUID(part)) == part for part in parts)


def _backup(s3, source, owner, output):
    with tarfile.open(fileobj=output, mode="w|") as archive:
        pages = s3.get_paginator("list_objects_v2").paginate(Bucket=source, **owner)
        for page in pages:
            for item in page.get("Contents", []):
                key = item["Key"]
                if not _valid_medical_key(key):
                    raise ValueError("invalid medical object key")
                obj = s3.get_object(Bucket=source, Key=key, **owner)
                info = tarfile.TarInfo(key)
                info.size = obj["ContentLength"]
                with obj["Body"] as stream:
                    archive.addfile(info, stream)


def _create_restore_bucket(s3, target, owner):
    if not re.fullmatch("hader-stage-restore-[a-z0-9-]+", target):
        raise ValueError("dedicated restore bucket required")
    try:
        s3.head_bucket(Bucket=target, **owner)
    except ClientError as exc:
        if exc.response["ResponseMetadata"]["HTTPStatusCode"] != 404:
            raise
    else:
        raise ValueError("restore target already exists")
    s3.create_bucket(Bucket=target)


def _restore(s3, target, owner, input_stream):
    _create_restore_bucket(s3, target, owner)
    with tarfile.open(fileobj=input_stream, mode="r|") as archive:
        for info in archive:
            if not info.isfile() or not _valid_medical_key(info.name):
                raise ValueError("invalid object in archive")
            with archive.extractfile(info) as stream:
                # Read one bounded member for SDK retries, never the complete archive.
                if info.size > MAX_RECORD_BYTES:
                    raise ValueError("oversized record in archive")
                s3.put_object(Bucket=target, Key=info.name, Body=stream.read(), **owner)


def run(action, archive):
    if archive != "-":
        raise ValueError("Use stdin/stdout with shell redirection for archive files")
    if action not in ("backup", "restore"):
        raise ValueError("Unknown archive action")
    endpoint = os.environ.get("S3_ENDPOINT")
    owner = bucket_owner_parameters(endpoint)
    s3 = boto3.client("s3", endpoint_url=endpoint)
    if action == "backup":
        _backup(s3, os.environ["S3_BUCKET"], owner, sys.stdout.buffer)
    else:
        _restore(s3, os.environ["RESTORE_BUCKET"], owner, sys.stdin.buffer)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["backup", "restore"])
    parser.add_argument(
        "archive", choices=["-"], help="Stream through stdin/stdout; redirect with the shell."
    )
    args = parser.parse_args()
    run(args.action, args.archive)
