"""Report trusted control actions against the original HTML catalogue."""

import argparse
import csv
import json
from collections import Counter, defaultdict
from pathlib import Path

INDEX = Path(__file__).with_name("portal-controls.csv")


def controls():
    with INDEX.open(encoding="utf8") as file:
        return {f"{row['page']}:{row['ordinal']}": row for row in csv.DictReader(file)}


def unique_selectors(rows):
    candidates = defaultdict(list)
    for ordinal, row in rows.items():
        for attribute, column in (
            ("id", "id"),
            ("data-hader-action", "typescript_action"),
            ("name", "name"),
        ):
            if value := row[column]:
                candidates[(row["page"], row["element"], attribute, value)].append(ordinal)
    result = defaultdict(list)
    for (page, element, attribute, value), ordinals in candidates.items():
        if len(ordinals) == 1:
            result[page].append(
                {"element": element, "attribute": attribute, "value": value, "ordinal": ordinals[0]}
            )
    return result


def stage_actions(file):
    actions = defaultdict(set)
    for line in file:
        event = json.loads(line)
        actions[event["control"]].add(event["test"])
    return actions


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("trace", type=Path, nargs="?")
    parser.add_argument("--selectors", action="store_true")
    parser.add_argument("--django", action="store_true")
    args = parser.parse_args()
    indexed = controls()
    if args.selectors:
        print(json.dumps(unique_selectors(indexed)))
        return
    if not args.trace:
        parser.error("Supply a trace file.")
    with args.trace.open(encoding="utf8") as file:
        actions = stage_actions(file) if args.django else json.load(file)

    unknown = actions.keys() - indexed.keys()
    if unknown:
        raise SystemExit("Trace references unknown controls: " + ", ".join(sorted(unknown)))
    if not actions:
        raise SystemExit("The browser test suite collected no control actions.")

    page_counts = Counter(control["page"] for control in indexed.values())
    exercised = Counter(indexed[key]["page"] for key in actions)
    print(f"Trusted browser actions touched {len(actions)} of {len(indexed)} catalogued controls.")
    if args.django:
        print(
            "Actions ran on original pages served by independent Django over HTTPS. Only unambiguous static controls are matched."
        )
    else:
        print("Original-page fixture uses simulated legacy responses.")
    print()
    print("| Page | Touched | Catalogued |")
    print("| --- | ---: | ---: |")
    for page, count in sorted(page_counts.items()):
        print(f"| {page} | {exercised[page]} | {count} |")


if __name__ == "__main__":
    main()
