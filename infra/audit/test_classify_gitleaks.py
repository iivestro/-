import subprocess
import unittest
from unittest.mock import patch

from classify_gitleaks import historical_source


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
        for path in (
            "../outside",
            "/outside",
            "dir/../file",
            "file\nHEAD",
            "file\rHEAD",
            "file\x00",
            "file:other",
            "dir\\file",
            "dir//file",
        ):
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
        for response in (b"missing\n", b"b" * 40 + b" tree 1\nx\n", b"b" * 40 + b" blob 8\nx\n"):
            with self.subTest(response=response), patch("classify_gitleaks.subprocess.run") as run:
                run.return_value = subprocess.CompletedProcess([], 0, stdout=response)
                with self.assertRaises(ValueError):
                    historical_source(self.item())


if __name__ == "__main__":
    unittest.main()
