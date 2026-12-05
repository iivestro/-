import unittest
from unittest.mock import patch, sentinel

from concurrent_reads import staging_connection


class StagingConnectionTests(unittest.TestCase):
    @patch("concurrent_reads.HTTPSConnection")
    def test_fixed_loopback_ports(self, connect):
        for port in (18443, 18449):
            with self.subTest(port=port):
                staging_connection(sentinel.context, port, 8)
                connect.assert_called_with("localhost", port, timeout=8, context=sentinel.context)

    @patch("concurrent_reads.HTTPSConnection")
    def test_reject_other_targets(self, connect):
        for port in (443, 80, 18444, "18443", "example.invalid"):
            with self.subTest(port=port), self.assertRaises(ValueError):
                staging_connection(sentinel.context, port, 8)
        connect.assert_not_called()
