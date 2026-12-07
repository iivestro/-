import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

REVIEW = Path(__file__).with_name("review_zap.py")


class ZapReviewTests(unittest.TestCase):
    def run_review(self, risk, evidence, plugin="10015"):
        with tempfile.TemporaryDirectory() as directory:
            report = Path(directory) / "report.json"
            report.write_text(json.dumps({"site": [{"alerts": [{
                "pluginid": plugin, "riskcode": risk, "instances": [{"evidence": evidence}],
            }]}]}))
            return subprocess.run([sys.executable, str(REVIEW), str(report)],
                                  capture_output=True, check=False).returncode

    def test_intentional_private_cache_policy_only(self):
        self.assertEqual(self.run_review("0", "private, no-store"), 0)
        self.assertEqual(self.run_review("0", "public, max-age=3600"), 1)
        self.assertEqual(self.run_review("0", "no-store"), 1)
        self.assertEqual(self.run_review("1", "private, no-store"), 1)
        self.assertEqual(self.run_review("2", "private, no-store"), 1)
        self.assertEqual(self.run_review("3", "private, no-store"), 1)
        self.assertEqual(self.run_review("0", "private, no-store", "99999"), 1)


if __name__ == "__main__":
    unittest.main()
