"""Fetch the exact Pillow source distribution and verify its committed hash."""
import hashlib
import json
import re
import sys
import tarfile
from pathlib import Path
from urllib.request import urlopen

root = Path(__file__).resolve().parents[2]
lock = (root / "services/booking-api/requirements-native.txt").read_text()
block = re.search(r"(?mi)^Pillow==13\.0\.0[^\n]*(?:\n[ \t]+--hash=sha256:[0-9a-f]{64}[^\n]*)+", lock)
assert block is not None
hashes = set(re.findall(r"--hash=sha256:([0-9a-f]{64})", block.group()))
with urlopen("https://pypi.org/pypi/Pillow/13.0.0/json", timeout=30) as response:
    metadata = json.load(response)
source = next(item for item in metadata["urls"] if item["packagetype"] == "sdist")
assert source["url"].startswith("https://files.pythonhosted.org/")
digest = source["digests"]["sha256"]
assert digest in hashes, "Source distribution is not in the reviewed lockfile"
destination = Path(sys.argv[1])
archive = destination / "pillow-13.0.0.tar.gz"
with urlopen(source["url"], timeout=60) as response:
    archive.write_bytes(response.read())
assert hashlib.sha256(archive.read_bytes()).hexdigest() == digest
with tarfile.open(archive) as tar:
    tar.extractall(destination, filter="data")
assert (destination / "pillow-13.0.0/src/_imagingmath.c").is_file()
