import subprocess
import unittest
from unittest.mock import patch

from classify_gitleaks import classification, historical_source


class HistoricalSourceTests(unittest.TestCase):
    def item(self, path="README.md"):
        return {"Commit": "a" * 40, "File": path, "StartLine": 2, "EndLine": 2}

    def test_blob_is_read_using_constant_command_and_validated_batch_input(self):
        blob = b"first\nsecond\nthird\n"
        output = b"b" * 40 + b" blob " + str(len(blob)).encode() + b"\n" + blob + b"\n"
        with patch("classify_gitleaks.subprocess.run") as run:
            run.return_value = subprocess.CompletedProcess([], 0, stdout=output)
            self.assertEqual(historical_source(self.item()), "second")
            self.assertEqual(run.call_args.args[0], ["git", "cat-file", "--batch"])
            self.assertEqual(run.call_args.kwargs["input"], b"a" * 40 + b":README.md\n")

    def test_rejects_invalid_paths_before_running_git(self):
        for path in ("../outside", "/outside", "dir/../file", "file\nHEAD", "file\rHEAD",
                     "file\x00", "file:other", "dir\\file", "dir//file"):
            with self.subTest(path=path), patch("classify_gitleaks.subprocess.run") as run:
                with self.assertRaises(ValueError):
                    historical_source(self.item(path))
                run.assert_not_called()

    def test_rejects_invalid_commit(self):
        item = self.item()
        item["Commit"] = "--help"
        with patch("classify_gitleaks.subprocess.run") as run:
            with self.assertRaises(ValueError):
                historical_source(item)
            run.assert_not_called()

    def test_rejects_missing_nonblob_and_incomplete_responses(self):
        for response in (b"missing\n", b"b" * 40 + b" tree 1\nx\n",
                         b"b" * 40 + b" blob 8\nx\n"):
            with self.subTest(response=response), patch("classify_gitleaks.subprocess.run") as run:
                run.return_value = subprocess.CompletedProcess([], 0, stdout=response)
                with self.assertRaises(ValueError):
                    historical_source(self.item())


class HistoricalCurveTests(unittest.TestCase):
    def test_exact_public_curve_and_review_source_lines(self):
        curve = "key.curve, " + "ec.SECP256R1"
        redacted = "key.curve, " + "REDACTED"
        apple = "459ff13414e082d1e746f9545798545f48e9f631"
        audit = "2f153cf256261a5d8027b8ce7e0313b4f581b77f"
        cases = (
            (apple, "services/booking-api/native/apple_integrity.py", 74, redacted, curve),
            (audit, "infra/audit/classify_gitleaks.py", 29, redacted + '"',
             f'and source.strip() == "{curve}"'),
            (audit, "infra/audit/test_classify_gitleaks.py", 31, redacted + '"',
             f'self.assertEqual(classification(item, "    {curve}"), "public_curve_type")'),
            (audit, "infra/audit/test_classify_gitleaks.py", 34, redacted + '"',
             f'classification({{**item, "Commit": "a" * 40}}, "{curve}"), "review"'),
        )
        for commit, path, line, match, source in cases:
            item = {
                "RuleID": "generic-api-key", "Secret": "REDACTED", "Match": match,
                "Commit": commit, "File": path, "StartLine": line, "EndLine": line,
            }
            with self.subTest(path=path, line=line):
                self.assertEqual(classification(item, source), "public_curve_type")
                self.assertEqual(classification(item, source.replace("SECP256R1", "unknown")), "review")
                self.assertEqual(classification({**item, "Commit": "a" * 40}, source), "review")
                self.assertEqual(classification({**item, "File": "other.py"}, source), "review")
                self.assertEqual(classification({**item, "EndLine": line + 1}, source), "review")
                self.assertEqual(classification({**item, "RuleID": "other"}, source), "review")
                self.assertEqual(classification({**item, "Secret": "unknown"}, source), "review")


class HistoricalGoChecksumTests(unittest.TestCase):
    def test_only_verified_historical_public_checksum_is_classified(self):
        item = {
            "RuleID": "generic-api-key",
            "Secret": "REDACTED",
            "Match": "oauth2 v0.37.0 " + "h1:" + "REDACTED",
            "Commit": "5b909cc03c3fcd98240c5e6e39d94263c44a877f",
            "File": "infra/images/seaweedfs-dependencies.patch",
            "StartLine": 50,
            "EndLine": 50,
        }
        source = (
            " golang.org/x/oauth2 v0.37.0 " + "h1:"
            + "JUlcxA8oAtauLfiH8FX2/" + "FkAWHAdi0QtGCGc+hofE98="
        )
        self.assertEqual(classification(item, source), "public_go_checksum")
        self.assertEqual(classification(item, source + "x"), "review")
        for field, value in (
            ("Commit", "a" * 40),
            ("File", "other.patch"),
            ("StartLine", 49),
            ("EndLine", 51),
            ("RuleID", "other"),
            ("Secret", "unknown"),
            ("Match", "other:REDACTED"),
        ):
            with self.subTest(field=field):
                self.assertEqual(classification({**item, field: value}, source), "review")


class HistoricalHospitalFixtureTests(unittest.TestCase):
    def test_only_exact_reviewed_fixture_is_classified(self):
        item = {
            "RuleID": "generic-api-key", "Secret": "REDACTED",
            "Match": 'password":"' + 'REDACTED"',
            "Commit": "af104e5529109c0e626a3466f3f8ea9e38ec26b9",
            "File": "services/booking-api/native/test_ambulance.py",
            "StartLine": 75, "EndLine": 75,
        }
        source = ('"password":"' + "Synthetic-hospital-" + 'test-90", '
                  '"governorate":"Najaf", "phone":"07000000002"}')
        self.assertEqual(classification(item, source), "historical_test_only")
        self.assertEqual(classification(item, source + "x"), "review")
        for field, value in (
            ("Commit", "a" * 40), ("File", "other.py"), ("StartLine", 74),
            ("EndLine", 76), ("RuleID", "other"), ("Secret", "unknown"),
            ("Match", "other:REDACTED"),
        ):
            with self.subTest(field=field):
                self.assertEqual(classification({**item, field: value}, source), "review")


if __name__ == "__main__":
    unittest.main()
