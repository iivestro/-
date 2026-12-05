"""Stream immutable medical objects to an offline tar. Restore only into disposable staging."""
import argparse
import os
import re
import sys
import tarfile
import boto3
from botocore.exceptions import ClientError
from uuid import UUID
from .storage_owner import bucket_owner_parameters


def run(action, archive):
    if archive != "-":
        raise ValueError("Use stdin/stdout with shell redirection for archive files")
    if action not in ("backup", "restore"):
        raise ValueError("Unknown archive action")
    endpoint = os.environ.get("S3_ENDPOINT")
    owner = bucket_owner_parameters(endpoint)
    s3 = boto3.client("s3", endpoint_url=endpoint)
    if action == "backup":
        source = os.environ["S3_BUCKET"]
        with tarfile.open(fileobj=sys.stdout.buffer, mode="w|") as out:
            for page in s3.get_paginator("list_objects_v2").paginate(Bucket=source, **owner):
                for item in page.get("Contents", []):
                    parts = item["Key"].split("/")
                    if len(parts) != 2 or any(str(UUID(part)) != part for part in parts):
                        raise ValueError("invalid medical object key")
                    obj = s3.get_object(Bucket=source, Key=item["Key"], **owner)
                    info = tarfile.TarInfo(item["Key"])
                    info.size = obj["ContentLength"]
                    with obj["Body"] as stream:
                        out.addfile(info, stream)
        return
    target = os.environ["RESTORE_BUCKET"]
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
    with tarfile.open(fileobj=sys.stdin.buffer, mode="r|") as src:
        for info in src:
            parts = info.name.split("/")
            if not info.isfile() or len(parts) != 2 or any(str(UUID(p)) != p for p in parts):
                raise ValueError("invalid object in archive")
            with src.extractfile(info) as stream:
                # v2 caps each upload at 10 MiB. Read one bounded member for SDK retries.
                if info.size > 10 * 1024 * 1024:
                    raise ValueError("oversized record in archive")
                s3.put_object(Bucket=target, Key=info.name, Body=stream.read(), **owner)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["backup", "restore"])
    parser.add_argument("archive", choices=["-"], help="Stream through stdin/stdout; redirect with the shell.")
    args = parser.parse_args()
    run(args.action, args.archive)
