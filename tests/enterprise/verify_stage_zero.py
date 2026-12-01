"""Stage-zero gate: protect the entire tracked runtime tree, not just tests/."""
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[2]
BASE = "b749bd1051b71ff71b905a984255ae211432ccfd"

def tree(root: Path, ref: str) -> dict[bytes, bytes]:
    data = subprocess.check_output(
        ["git", "-C", str(root), "ls-tree", "-r", "-z", "--full-tree", ref]
    )
    files = {}
    for row in data.split(b"\0"):
        if not row:
            continue
        meta, path = row.split(b"\t", 1)
        files[path] = meta
    return files

def preparation_only(path: bytes) -> bool:
    return path.startswith((b"docs/", b"tests/", b".github/workflows/"))

def runtime_changes(before: dict[bytes, bytes], after: dict[bytes, bytes]) -> list[bytes]:
    return sorted(path for path in before.keys() | after.keys()
                  if before.get(path) != after.get(path) and not preparation_only(path))

def main() -> int:
    before, after = tree(ROOT, BASE), tree(ROOT, "HEAD")
    changed = runtime_changes(before, after)
    if changed:
        for path in changed:
            print("Runtime change blocked:", path.decode("utf-8", "replace"))
        return 1
    print(f"PASS: {len(before)} baseline tracked files compared; all runtime, UI, asset and database source files match.")
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
