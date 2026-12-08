import os
from unittest.mock import patch

from django.test import SimpleTestCase
from .storage_owner import bucket_owner_parameters


class BucketOwnerTests(SimpleTestCase):
    def test_owner_is_bound_to_requests(self):
        with patch.dict(os.environ, {"S3_EXPECTED_BUCKET_OWNER": "123456789012"}):
            self.assertEqual(
                bucket_owner_parameters("https://s3.us-east-1.amazonaws.com"),
                {"ExpectedBucketOwner": "123456789012"},
            )

    def test_aws_requires_configured_owner(self):
        with patch.dict(os.environ, {"S3_EXPECTED_BUCKET_OWNER": ""}):
            for endpoint in (
                None,
                "https://s3.amazonaws.com",
                "https://s3.cn-north-1.amazonaws.com.cn",
            ):
                with self.subTest(endpoint=endpoint), self.assertRaises(ValueError):
                    bucket_owner_parameters(endpoint)

    def test_compatible_storage_and_invalid_ids(self):
        with patch.dict(os.environ, {"S3_EXPECTED_BUCKET_OWNER": ""}):
            self.assertEqual(bucket_owner_parameters("http://objects:8333"), {})
            self.assertEqual(bucket_owner_parameters("https://s3.example.invalid"), {})
        with patch.dict(os.environ, {"S3_EXPECTED_BUCKET_OWNER": "invalid"}):
            with self.assertRaises(ValueError):
                bucket_owner_parameters("https://s3.example.invalid")
