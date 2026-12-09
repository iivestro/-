"""Download the reviewed official Pillow sdist, without accepting redirects."""
import hashlib
import http.client
import json
import ssl
import sys
import tarfile
from pathlib import Path
from urllib.parse import urlsplit

# Published PyPI release-file SHA256, independently reviewed against
# the PyPI provenance subject for pillow-13.0.0.tar.gz on 2026-12-09.
EXPECTED = "cdcd1ba258178f7356d74170c9a81ba4eab6a5d55748bc402a5a2a6fe6be3510"
FILENAME = "pillow-13.0.0.tar.gz"


def https_get(host, path, limit):
    """Fetch from the two permitted public hosts, with TLS verification."""
    if host not in {"pypi.org", "files.pythonhosted.org"}:
        raise ValueError("Unexpected download host")
    connection = http.client.HTTPSConnection(
        host, timeout=60, context=ssl.create_default_context()
    )
    try:
        connection.request("GET", path)
        response = connection.getresponse()
        if response.status != 200:
            raise RuntimeError(f"Unexpected HTTP status: {response.status}")
        data = response.read(limit + 1)
        if len(data) > limit:
            raise RuntimeError("Response exceeds download size limit")
        return data
    finally:
        connection.close()


metadata = json.loads(https_get("pypi.org", "/pypi/Pillow/13.0.0/json", 4 * 1024 * 1024))
sources = [
    item for item in metadata["urls"]
    if item["packagetype"] == "sdist" and item["filename"] == FILENAME
]
if len(sources) != 1:
    raise RuntimeError("Expected exactly one official source distribution")
source = sources[0]
if source["digests"]["sha256"] != EXPECTED:
    raise RuntimeError("PyPI metadata differs from the independently pinned hash")
url = urlsplit(source["url"])
if (
    url.scheme != "https" or url.netloc != "files.pythonhosted.org"
    or not url.path.startswith("/packages/")
    or not url.path.endswith("/" + FILENAME)
    or url.query or url.fragment
):
    raise ValueError("Unexpected source distribution URL")
data = https_get("files.pythonhosted.org", url.path, 64 * 1024 * 1024)
actual = hashlib.sha256(data).hexdigest()
if actual != EXPECTED:
    raise RuntimeError("Source archive failed SHA256 verification")
print("Verified official Pillow source SHA256:", actual)
destination = Path(sys.argv[1])
archive = destination / FILENAME
archive.write_bytes(data)
with tarfile.open(archive) as tar:
    tar.extractall(destination, filter="data")
if not (destination / "pillow-13.0.0/src/_imagingmath.c").is_file():
    raise RuntimeError("Expected source file missing")
