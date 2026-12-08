"""Exercise archive and bucket safety with synthetic in-memory objects only."""

import io
import os
import tarfile
from types import SimpleNamespace
from unittest.mock import Mock, patch
from uuid import uuid4

from botocore.exceptions import ClientError, EndpointConnectionError
from django.test import SimpleTestCase

from .archive import MAX_RECORD_BYTES, _backup, _restore, run
from .init_bucket import MAX_ATTEMPTS, initialize

BUCKET = "hader-stage-medical"
TARGET = "hader-stage-restore-fixture"
OWNER = {"ExpectedBucketOwner": "123456789012"}


def service_error(code):
    return ClientError({"ResponseMetadata": {"HTTPStatusCode": code}}, "HeadBucket")


def archive_bytes(name, data=b"synthetic", kind=tarfile.REGTYPE):
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode="w") as archive:
        info = tarfile.TarInfo(name)
        info.type = kind
        info.size = len(data) if kind == tarfile.REGTYPE else 0
        archive.addfile(info, io.BytesIO(data))
    buffer.seek(0)
    return buffer


class ArchiveLifecycleTests(SimpleTestCase):
    def setUp(self):
        self.key = f"{uuid4()}/{uuid4()}"
        self.s3 = Mock()

    def test_backup_round_trip_preserves_key_and_bytes(self):
        payload = b"synthetic"
        pages = self.s3.get_paginator.return_value.paginate
        pages.return_value = [{}, {"Contents": [{"Key": self.key}]}]
        self.s3.get_object.return_value = {
            "ContentLength": len(payload),
            "Body": io.BytesIO(payload),
        }
        buffer = io.BytesIO()
        _backup(self.s3, BUCKET, OWNER, buffer)
        pages.assert_called_once_with(Bucket=BUCKET, **OWNER)
        self.s3.get_object.assert_called_once_with(Bucket=BUCKET, Key=self.key, **OWNER)
        buffer.seek(0)
        target = Mock()
        target.head_bucket.side_effect = service_error(404)
        _restore(target, TARGET, OWNER, buffer)
        target.create_bucket.assert_called_once_with(Bucket=TARGET)
        target.put_object.assert_called_once_with(
            Bucket=TARGET, Key=self.key, Body=payload, **OWNER
        )

    def test_backup_rejects_nonmedical_key_before_read(self):
        self.s3.get_paginator.return_value.paginate.return_value = [
            {"Contents": [{"Key": "untrusted"}]}
        ]
        with self.assertRaises(ValueError):
            _backup(self.s3, BUCKET, {}, io.BytesIO())
        self.s3.get_object.assert_not_called()

    def test_restore_rejects_existing_and_nondisposable_buckets(self):
        for target in (BUCKET, TARGET):
            with self.subTest(target=target), self.assertRaises(ValueError):
                _restore(self.s3, target, {}, archive_bytes(self.key))
        self.s3.create_bucket.assert_not_called()
        self.s3.put_object.assert_not_called()

    def test_restore_preserves_storage_access_denial(self):
        self.s3.head_bucket.side_effect = service_error(403)
        with self.assertRaises(ClientError):
            _restore(self.s3, TARGET, {}, archive_bytes(self.key))
        self.s3.create_bucket.assert_not_called()

    def test_restore_rejects_unsafe_members(self):
        for name, kind in (("untrusted", tarfile.REGTYPE), (self.key, tarfile.SYMTYPE)):
            with self.subTest(name=name, kind=kind):
                self.s3.head_bucket.side_effect = service_error(404)
                with self.assertRaises(ValueError):
                    _restore(self.s3, TARGET, {}, archive_bytes(name, kind=kind))
        self.s3.put_object.assert_not_called()

    def test_restore_rejects_oversized_member(self):
        self.s3.head_bucket.side_effect = service_error(404)
        with self.assertRaisesMessage(ValueError, "oversized record"):
            _restore(self.s3, TARGET, {}, archive_bytes(self.key, b"x" * (MAX_RECORD_BYTES + 1)))
        self.s3.put_object.assert_not_called()

    def test_cli_routes_to_stream_helpers(self):
        environment = {
            "S3_ENDPOINT": "https://storage.invalid",
            "S3_BUCKET": BUCKET,
            "RESTORE_BUCKET": TARGET,
        }
        with (
            patch.dict(os.environ, environment, clear=True),
            patch("native.archive.boto3.client", return_value=self.s3),
            patch("native.archive._backup") as backup,
            patch("native.archive._restore") as restore,
            patch(
                "native.archive.sys",
                SimpleNamespace(
                    stdin=SimpleNamespace(buffer=io.BytesIO()),
                    stdout=SimpleNamespace(buffer=io.BytesIO()),
                ),
            ) as streams,
        ):
            run("backup", "-")
            run("restore", "-")
            backup.assert_called_once_with(self.s3, BUCKET, {}, streams.stdout.buffer)
            restore.assert_called_once_with(self.s3, TARGET, {}, streams.stdin.buffer)


class BucketLifecycleTests(SimpleTestCase):
    def setUp(self):
        self.client_mock = Mock()
        self.environment = {"S3_BUCKET": BUCKET, "S3_ENDPOINT": "https://storage.invalid"}

    def test_existing_and_missing_bucket_enable_versioning(self):
        for missing in (False, True):
            with self.subTest(missing=missing):
                self.client_mock.reset_mock(side_effect=True)
                if missing:
                    self.client_mock.head_bucket.side_effect = service_error(404)
                with (
                    patch.dict(os.environ, self.environment, clear=True),
                    patch("native.init_bucket.boto3.client", return_value=self.client_mock),
                ):
                    initialize()
                self.assertEqual(self.client_mock.create_bucket.call_count, int(missing))
                self.client_mock.put_bucket_versioning.assert_called_once_with(
                    Bucket=BUCKET, VersioningConfiguration={"Status": "Enabled"}
                )

    def test_denied_bucket_does_not_trigger_creation(self):
        self.client_mock.head_bucket.side_effect = service_error(403)
        with (
            patch.dict(os.environ, self.environment, clear=True),
            patch("native.init_bucket.boto3.client", return_value=self.client_mock),
            self.assertRaises(ClientError),
        ):
            initialize()
        self.client_mock.create_bucket.assert_not_called()

    def test_production_bucket_rejected_before_client_creation(self):
        with (
            patch.dict(os.environ, {**self.environment, "S3_BUCKET": "other"}, clear=True),
            patch("native.init_bucket.boto3.client") as client,
            self.assertRaises(ValueError),
        ):
            initialize()
        client.assert_not_called()

    def test_endpoint_retry_is_bounded_and_recovers(self):
        error = EndpointConnectionError(endpoint_url="https://storage.invalid")
        for failures in (1, MAX_ATTEMPTS):
            with self.subTest(failures=failures):
                self.client_mock.reset_mock(side_effect=True)
                self.client_mock.head_bucket.side_effect = [error] * failures + [None]
                with (
                    patch.dict(os.environ, self.environment, clear=True),
                    patch("native.init_bucket.boto3.client", return_value=self.client_mock),
                    patch("native.init_bucket.time.sleep") as sleep,
                ):
                    if failures == MAX_ATTEMPTS:
                        with self.assertRaises(EndpointConnectionError):
                            initialize()
                        self.client_mock.put_bucket_versioning.assert_not_called()
                    else:
                        initialize()
                        self.client_mock.put_bucket_versioning.assert_called_once()
                    self.assertEqual(sleep.call_count, min(failures, MAX_ATTEMPTS - 1))
