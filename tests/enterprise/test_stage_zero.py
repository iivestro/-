"""Offline regression tests; no application endpoint or database is contacted."""
import subprocess
import tempfile
import unittest
from pathlib import Path

from verify_stage_zero import ROOT, runtime_changes, tree


class StageZeroTest(unittest.TestCase):
    def test_repository_root(self):
        self.assertTrue((ROOT / "index.html").is_file())
        self.assertTrue((ROOT / "tests" / "validate_package.py").is_file())
        self.assertIn(b"index.html", tree(ROOT, "HEAD"))

    def test_documentation_tests_workflows_allowed(self):
        before = {b"index.html": b"old"}
        after = {**before, b"docs/report.md": b"x", b"tests/check.py": b"x",
                 b".github/workflows/check.yml": b"x"}
        self.assertEqual(runtime_changes(before, after), [])

    def test_runtime_modified_deleted_added_or_mode_changed(self):
        before = {b"index.html": b"old", b"supabase/schema.sql": b"old",
                  b"assets/logo.png": b"old", b"bell.js": b"100644 hash"}
        after = {b"index.html": b"new", b"assets/logo.png": b"old",
                 b"bell.js": b"100755 hash", b"new.js": b"new"}
        self.assertEqual(runtime_changes(before, after),
                         [b"bell.js", b"index.html", b"new.js", b"supabase/schema.sql"])

    def test_full_tree_from_nested_directory(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            def git(*args):
                return subprocess.check_output(["git", "-C", str(root), *args])
            git("init", "-q")
            (root / "tests").mkdir()
            (root / "index.html").write_text("initial")
            (root / "tests" / "test.py").write_text("test")
            git("add", ".")
            git("-c", "user.name=Offline test", "-c", "user.email=test@example.invalid",
                "commit", "-qm", "baseline")
            self.assertEqual(tree(root, "HEAD"), tree(root / "tests", "HEAD"))
            self.assertIn(b"index.html", tree(root / "tests", "HEAD"))


if __name__ == "__main__":
    unittest.main()
