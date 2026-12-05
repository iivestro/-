"""Verify the disposable CI checkout can recreate all tracked browser/load runtimes from TypeScript."""
import json
import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
PORTALS = ROOT / "web/portals"
STAGE_SESSION = "services/booking-api/native/stage_portals/native-session.js"


def run(*args, cwd=ROOT):
    subprocess.run(args, cwd=cwd, check=True)


def main():
    run("git", "diff", "--quiet", "HEAD", "--")
    run("npm", "run", "build:load", "--prefix", "web/portals")
    run("python3", "tests/check_javascript.py")
    outputs = set(json.loads(subprocess.check_output(
        ["node", "build.mts", "--outputs"], cwd=PORTALS
    )))
    outputs.add(STAGE_SESSION)
    load_outputs = {
        f"tests/load/{source.stem}.js"
        for source in (PORTALS / "load").glob("*.ts")
        if not source.name.endswith(".d.ts")
    }
    expected_tracked = outputs.copy()
    outputs.update(load_outputs)
    load_reference = {name: (ROOT / name).read_bytes() for name in load_outputs}
    tracked = set(subprocess.check_output(
        ["git", "ls-files", "-z"], cwd=ROOT
    ).decode().split(chr(0)))
    javascript = {name for name in tracked if Path(name).suffix in {".js", ".jsx", ".mjs", ".cjs"}}
    if javascript != expected_tracked:
        raise SystemExit(f"Runtime inventory mismatch: {sorted(javascript ^ expected_tracked)}")
    for relative in sorted(outputs):
        target = ROOT / relative
        if not target.is_file() or not target.resolve().is_relative_to(ROOT):
            raise SystemExit(f"Unsafe or missing runtime path: {relative}")
    for relative in sorted(outputs):
        (ROOT / relative).unlink()
    run("npm", "run", "build", "--prefix", "web/portals")
    run("npm", "run", "build:load", "--prefix", "web/portals")
    for name, expected in load_reference.items():
        if (ROOT / name).read_bytes() != expected:
            raise SystemExit(f"Non-deterministic load runtime: {name}")
    (ROOT / STAGE_SESSION).write_bytes((ROOT / "assets/js/api/native-session.js").read_bytes())
    if any(not (ROOT / relative).is_file() for relative in outputs):
        raise SystemExit("Not all runtime files were regenerated")
    run("python3", "tests/check_javascript.py")
    run("npm", "test", "--prefix", "web/portals")
    run("node", "--test", "tests/native-session.test.mts")
    run("python3", "tests/validate_package.py")
    # The stage transport regression test checks complete compiler-token parity.
    # All other generated outputs must match the tracked reference byte for byte.
    run("git", "diff", "--exit-code", "HEAD", "--", *sorted(expected_tracked - {STAGE_SESSION}))
    print(f"PASS: recreated {len(outputs)} runtime files from TypeScript in a disposable checkout.")


if __name__ == "__main__":
    main()
