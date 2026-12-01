import copy
import json
import unittest
from collections import Counter
from pathlib import Path
from verify_rpc_parity import compare


class CatalogTest(unittest.TestCase):
    def setUp(self):
        self.row = {"name": "synthetic_rpc", "args": "p_id uuid", "result": "uuid",
                    "allowed": True, "anonymous": False, "fingerprint": "a"}

    def status(self, changes):
        other = {**self.row, **changes}
        return next(iter(compare([self.row], [other]).values()))

    def test_identical(self):
        self.assertEqual(self.status({}), "identical")

    def test_argument_difference(self):
        self.assertEqual(self.status({"args": "p_id text"}), "missing_or_signature")

    def test_result_difference(self):
        self.assertEqual(self.status({"result": "boolean"}), "return_mismatch")

    def test_grant_difference(self):
        self.assertEqual(self.status({"allowed": False}), "grant_mismatch")
        self.assertEqual(self.status({"anonymous": True}), "grant_mismatch")

    def test_body_difference(self):
        self.assertEqual(self.status({"fingerprint": "b"}), "body_review_required")

    def test_observed_snapshot(self):
        data = json.loads(Path(__file__).with_name("rpc_catalog_snapshot.json").read_text(encoding="utf-8"))
        results = compare(data["production"], data["staging"])
        self.assertEqual(len(results), 17)
        self.assertEqual(Counter(results.values()), Counter({
            "identical": 3, "body_review_required": 7,
            "missing_or_signature": 6, "return_mismatch": 1
        }))
