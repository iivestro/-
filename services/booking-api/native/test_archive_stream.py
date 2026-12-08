from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from django.test import SimpleTestCase

from .archive import run


class ArchiveStreamTests(SimpleTestCase):
    def test_direct_path_rejected_before_network_access(self):
        with TemporaryDirectory() as temporary, patch("native.archive.boto3.client") as client:
            for action in ("backup", "restore"):
                for filename in (
                    "../../private.tar",
                    str(Path(temporary) / "private.tar"),
                    "records.tar",
                ):
                    with self.subTest(action=action, filename=filename):
                        with self.assertRaises(ValueError):
                            run(action, filename)
            client.assert_not_called()

    def test_unknown_action_rejected_before_network_access(self):
        with patch("native.archive.boto3.client") as client:
            with self.assertRaises(ValueError):
                run("unknown", "-")
            client.assert_not_called()
