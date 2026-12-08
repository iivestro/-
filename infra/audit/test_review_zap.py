import json
import subprocess
import sys
import unittest
from pathlib import Path

REVIEW = Path(__file__).with_name("review_zap.py")


class ZapReviewTests(unittest.TestCase):
    def run_review(self, risk, evidence, plugin="10015"):
        report = json.dumps(
            {
                "site": [
                    {
                        "alerts": [
                            {
                                "pluginid": plugin,
                                "riskcode": risk,
                                "instances": [{"evidence": evidence}],
                            }
                        ]
                    }
                ]
            }
        )
        return subprocess.run(
            [sys.executable, str(REVIEW)], input=report, text=True, capture_output=True, check=False
        ).returncode

    def test_intentional_private_cache_policy_only(self):
        self.assertEqual(self.run_review("0", "private, no-store"), 0)
        self.assertEqual(self.run_review("0", "public, max-age=3600"), 1)
        self.assertEqual(self.run_review("0", "no-store"), 1)
        self.assertEqual(self.run_review("1", "private, no-store"), 1)
        self.assertEqual(self.run_review("2", "private, no-store"), 1)
        self.assertEqual(self.run_review("3", "private, no-store"), 1)
        self.assertEqual(self.run_review("0", "private, no-store", "99999"), 1)

    def test_missing_scan_site_is_rejected(self):
        result = subprocess.run(
            [sys.executable, str(REVIEW)],
            input='{"site":[]}',
            text=True,
            capture_output=True,
            check=False,
        )
        self.assertNotEqual(result.returncode, 0)


if __name__ == "__main__":
    unittest.main()
