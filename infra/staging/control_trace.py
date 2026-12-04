"""Summarize trusted actions recorded by the original-page browser fixtures."""
import csv
import json
import sys
from collections import Counter
from pathlib import Path

with Path(__file__).with_name("portal-controls.csv").open() as file:
    controls = {f"{row['page']}:{row['ordinal']}": row for row in csv.DictReader(file)}
with Path(sys.argv[1]).open() as file:
    actions = json.load(file)
unknown = actions.keys() - controls.keys()
if unknown:
    raise SystemExit("Trace references unknown controls: " + ", ".join(sorted(unknown)))
if not actions:
    raise SystemExit("The browser test suite collected no control actions.")

page_counts = Counter(control["page"] for control in controls.values())
exercised = Counter(controls[key]["page"] for key in actions)
print(f"Trusted browser actions touched {len(actions)} of {len(controls)} catalogued controls.")
print("Original-page fixture uses simulated legacy responses. Functional parity needs independent Django journeys.")
print()
print("| Page | Touched | Catalogued |")
print("| --- | ---: | ---: |")
for page, count in sorted(page_counts.items()):
    print(f"| {page} | {exercised[page]} | {count} |")
