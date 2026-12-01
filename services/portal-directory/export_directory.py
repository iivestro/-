"""Generate the public portal directory from the same ranking rules as the API."""
import json
from pathlib import Path
from ranking import related

root = Path(__file__).resolve().parent
catalog = json.loads((root / "catalog.json").read_text())
rows = {page: related(page) for page, _, _ in catalog}
target = root.parents[1] / "assets" / "directory.json"
target.write_text(json.dumps(rows, ensure_ascii=False, indent=2) + "\n")
