"""Stream immutable staging objects to/from an offline tar. Restore only to a fresh bucket."""
import argparse
import os
import re
import sys
import tarfile
import boto3
from botocore.exceptions import ClientError
from uuid import UUID


def run(action, archive):
    s3 = boto3.client("s3", endpoint_url=os.environ["S3_ENDPOINT"])
    source = "hader-stage-medical"
    if action == "backup":
        with (tarfile.open(fileobj=sys.stdout.buffer, mode="w|") if archive == "-"
              else tarfile.open(archive, "x")) as out:
            for page in s3.get_paginator("list_objects_v2").paginate(Bucket=source):
                for item in page.get("Contents", []):
                    obj = s3.get_object(Bucket=source, Key=item["Key"])
                    info = tarfile.TarInfo(item["Key"])
                    info.size = obj["ContentLength"]
                    with obj["Body"] as stream:
                        out.addfile(info, stream)
        return
    target = os.environ["RESTORE_BUCKET"]
    if not re.fullmatch("hader-stage-restore-[a-z0-9-]+", target):
        raise ValueError("dedicated restore bucket required")
    try:
        s3.head_bucket(Bucket=target)
    except ClientError as exc:
        if exc.response["ResponseMetadata"]["HTTPStatusCode"] != 404:
            raise
    else:
        raise ValueError("restore target already exists")
    s3.create_bucket(Bucket=target)
    with (tarfile.open(fileobj=sys.stdin.buffer, mode="r|") if archive == "-"
          else tarfile.open(archive)) as src:
        for info in src:
            parts = info.name.split("/")
            if not info.isfile() or len(parts) != 2 or any(str(UUID(p)) != p for p in parts):
                raise ValueError("invalid object in archive")
            with src.extractfile(info) as stream:
                # v2 caps each upload at 10 MiB. Read one bounded member for SDK retries.
                if info.size > 10 * 1024 * 1024:
                    raise ValueError("oversized record in archive")
                s3.put_object(Bucket=target, Key=info.name, Body=stream.read())


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["backup", "restore"])
    parser.add_argument("archive")
    args = parser.parse_args()
    run(args.action, args.archive)
