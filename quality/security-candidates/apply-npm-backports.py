"""Apply the upstream fixes to the installed, lock-verified packages for tests only."""
from pathlib import Path
import json
import subprocess

root = Path(__file__).resolve().parents[2]
candidate = Path(__file__).resolve().parent
counts = {"picomatch": 0, "xml2js": 0}
for workspace in ("apps", "quality"):
    directory = root / workspace
    packages = json.loads((directory / "package-lock.json").read_text())["packages"]
    for name, details in packages.items():
        package = name.rsplit("/", 1)[-1]
        if package not in counts or not name:
            continue
        target = directory / name
        expected = {"picomatch": {"2.3.2", "4.0.7"}, "xml2js": {"0.6.2"}}
        if details["version"] not in expected[package]:
            raise RuntimeError(f"Unexpected candidate version: {package} {details['version']}")
        subprocess.run(
            ["/usr/bin/patch", "--batch", "--forward", "--fuzz=0", "-p1", "-i",
             str(candidate / f"{package}.patch")],
            cwd=target, check=True,
        )
        counts[package] += 1
        print(f"Patched {workspace}/{name} ({details['version']})")
if not all(counts.values()):
    raise RuntimeError(f"Missing backport targets: {counts}")
