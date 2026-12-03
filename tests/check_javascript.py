"""Check the provenance of tracked browser, worker and tooling JavaScript."""
import hashlib
import json
import subprocess
import tempfile
from pathlib import Path

root = Path(__file__).resolve().parents[1]
portals = root / "web/portals"
outputs = set(json.loads(subprocess.check_output(["node", "build.mts", "--outputs"], cwd=portals)))
# The native-session regression test compares the full token stream to the TS compiler output.
outputs.add("services/booking-api/native/stage_portals/native-session.js")
with tempfile.TemporaryDirectory() as tmp:
    subprocess.run(["node_modules/.bin/tsc", "-p", "tsconfig.load.json", "--outDir", tmp], cwd=portals, check=True)
    for generated in Path(tmp).glob("*.js"):
        target = Path("tests/load") / generated.name
        if (root / target).read_bytes() != generated.read_bytes():
            raise SystemExit(f"Rebuild {target} from its TypeScript source")
        outputs.add(str(target))
legacy = json.loads((root / "tests/legacy-javascript.json").read_text())
tracked = subprocess.check_output(["git", "ls-files", "-z"], cwd=root).decode().split("\0")
for name in tracked:
    if Path(name).suffix.lower() not in {".js", ".jsx", ".mjs", ".cjs"} or name in outputs:
        continue
    if legacy.get(name) != hashlib.sha256((root / name).read_bytes()).hexdigest():
        raise SystemExit(f"Unverified JavaScript: {name}. Supply a compiled TypeScript source or convert to Python.")
if legacy.keys() - set(tracked):
    raise SystemExit("Remove converted files from the legacy inventory.")
print(f"{len(outputs)} generated outputs, {len(legacy)} remaining legacy JavaScript files")
