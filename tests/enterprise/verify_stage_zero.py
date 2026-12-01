"""Stage-zero gate: runtime and visual source must remain unchanged."""
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1]
BASE = "b749bd1051b71ff71b905a984255ae211432ccfd"

def tree(ref: str) -> dict[bytes, bytes]:
    data = subprocess.check_output(["git", "ls-tree", "-r", "-z", ref], cwd=ROOT)
    files = {}
    for row in data.split(b"\0"):
        if not row:
            continue
        meta, path = row.split(b"\t", 1)
        files[path] = meta
    return files

def preparation_only(path: bytes) -> bool:
    return path.startswith((b"docs/", b"tests/", b".github/workflows/"))

before, after = tree(BASE), tree("HEAD")
changed = sorted(path for path in before.keys() | after.keys()
                 if before.get(path) != after.get(path) and not preparation_only(path))
if changed:
    for path in changed:
        print("Runtime change blocked:", path.decode("utf-8", "replace"))
    raise SystemExit(1)
print("PASS: all runtime, UI, asset and database source files match the baseline.")
