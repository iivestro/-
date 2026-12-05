"""Recreate and verify browser and load runtimes without committed JavaScript."""
import json
import os
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PORTALS = ROOT / "web/portals"
STAGE_SESSION = "services/booking-api/native/stage_portals/native-session.js"

def run(*args, cwd=ROOT):
    subprocess.run(args, cwd=cwd, check=True)

def build():
    run("npm", "run", "build", "--prefix", "web/portals")
    run("npm", "run", "build:load", "--prefix", "web/portals")

def main():
    run("git", "diff", "--quiet", "HEAD", "--")
    outputs = set(json.loads(subprocess.check_output(
        ["node", "build.mts", "--outputs"], cwd=PORTALS
    )))
    outputs.update(f"tests/load/{source.stem}.js"
                   for source in (PORTALS / "load").glob("*.ts")
                   if not source.name.endswith(".d.ts"))
    tracked = set(subprocess.check_output(["git", "ls-files", "-z"], cwd=ROOT).decode().split(chr(0)))
    javascript = {name for name in tracked if Path(name).suffix in {".js", ".jsx", ".mjs", ".cjs"}}
    if javascript:
        raise SystemExit(f"Tracked generated or handwritten JavaScript: {sorted(javascript)}")
    def remove_outputs():
        for relative in sorted(outputs):
            target = ROOT / relative
            if target.is_symlink() or not target.resolve().is_relative_to(ROOT):
                raise SystemExit(f"Unsafe runtime path: {relative}")
            if target.exists():
                target.unlink()
    remove_outputs()
    build()
    reference = {name: (ROOT / name).read_bytes() for name in outputs}
    remove_outputs()
    build()
    for name, expected in reference.items():
        if (ROOT / name).read_bytes() != expected:
            raise SystemExit(f"Non-deterministic runtime: {name}")
    baseline = os.environ.get("HADER_RUNTIME_BASELINE")
    if baseline:
        previous = subprocess.check_output(["git", "ls-tree", "-r", "-z", "--name-only", baseline], cwd=ROOT).decode().split(chr(0))
        previous_js = {name for name in previous if Path(name).suffix in {".js", ".jsx", ".mjs", ".cjs"}}
        if not previous_js.issubset(outputs):
            raise SystemExit(f"Runtime paths lost: {sorted(previous_js - outputs)}")
        for name in sorted(previous_js - {STAGE_SESSION}):
            old = subprocess.check_output(["git", "show", f"{baseline}:{name}"], cwd=ROOT)
            if reference[name] != old:
                raise SystemExit(f"Migration changed runtime bytes: {name}")
        print(f"PASS: {len(previous_js - {STAGE_SESSION})} previously tracked runtimes match the baseline byte for byte; stage transport checked by token regression test.")
    run("python3", "tests/check_javascript.py")
    run("npm", "test", "--prefix", "web/portals")
    run("node", "--test", "tests/native-session.test.mts")
    run("python3", "tests/validate_package.py")
    run("git", "diff", "--exit-code", "HEAD", "--")
    print(f"PASS: recreated {len(outputs)} runtimes twice from a source-only checkout.")

if __name__ == "__main__":
    main()
