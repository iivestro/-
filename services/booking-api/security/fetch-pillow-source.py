"""Verify the downloaded official source before extracting into the isolated workspace."""
import hashlib
import tarfile
from pathlib import Path

EXPECTED = "cdcd1ba258178f7356d74170c9a81ba4eab6a5d55748bc402a5a2a6fe6be3510"
FILENAME = "pillow-13.0.0.tar.gz"


def main() -> None:
    """Reject unverified archives and extract only into the test working directory."""
    archive = Path(FILENAME)
    actual = hashlib.sha256(archive.read_bytes()).hexdigest()
    if actual != EXPECTED:
        raise RuntimeError("Source archive failed SHA256 verification")
    print("Verified official Pillow source SHA256:", actual)
    with tarfile.open(archive) as source:
        source.extractall(Path.cwd(), filter="data")
    if not Path("pillow-13.0.0/src/_imagingmath.c").is_file():
        raise RuntimeError("Expected source file missing")


if __name__ == "__main__":
    main()
