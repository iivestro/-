"""Check the provenance of tracked browser, worker and tooling JavaScript."""
from html.parser import HTMLParser
import json
import subprocess
import tempfile
from pathlib import Path

root = Path(__file__).resolve().parents[1]
portals = root / "web/portals"
outputs = set(json.loads(subprocess.check_output(["node", "build.mts", "--outputs"], cwd=portals)))
# The native-session regression test compares the full token stream to the TS compiler output.
outputs.add("services/booking-api/native/stage_portals/native-session.js")
tracked_files = set(subprocess.check_output(["git", "ls-files", "-z"], cwd=root).decode().split("\0"))
with tempfile.TemporaryDirectory() as tmp:
    subprocess.run(["node_modules/.bin/tsc", "-p", "tsconfig.load.json", "--outDir", tmp], cwd=portals, check=True)
    for generated in Path(tmp).glob("*.js"):
        target = Path("tests/load") / generated.name
        if (root / target).read_bytes() != generated.read_bytes():
            raise SystemExit(f"Rebuild {target} from its TypeScript source")
        if str(target) in tracked_files:
            raise SystemExit(f"Generated load runtime must not be tracked: {target}")
class NoInlineHandlers(HTMLParser):
    def handle_starttag(self, tag, attrs):
        for name, _ in attrs:
            if name.startswith("on"):
                raise ValueError(f"Inline event handler {name} on {tag}")


tracked = subprocess.check_output(["git", "ls-files", "-z"], cwd=root).decode().split("\0")
for name in tracked:
    suffix = Path(name).suffix.lower()
    if suffix in {".js", ".jsx", ".mjs", ".cjs"} and name not in outputs:
        raise SystemExit(f"Unverified JavaScript: {name}. Supply a compiled TypeScript source or convert to Python.")
    if suffix == ".html":
        try:
            NoInlineHandlers().feed((root / name).read_text(encoding="utf8"))
        except ValueError as error:
            raise SystemExit(f"{name}: {error}") from error
print(f"{len(outputs)} tracked browser outputs, generated load runtimes verified, 0 handwritten JavaScript files, 0 inline HTML handlers")
