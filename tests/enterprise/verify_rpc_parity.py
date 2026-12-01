"""Offline comparison of a manually refreshed, read-only RPC catalog snapshot.

A matching signature is necessary, not proof of equivalent access or behavior.
No network, credentials, database writes, or patient data.
"""
import argparse
import json
from pathlib import Path


def compare(production, staging):
    result = {}
    for row in production:
        if not row["allowed"]:
            continue
        key = row["name"] + "(" + row["args"] + ")"
        other = next((x for x in staging if x["name"] == row["name"] and x["args"] == row["args"]), None)
        if row["anonymous"]:
            status = "anonymous_production_grant"
        elif other is None:
            status = "missing_or_signature"
        elif not other["allowed"] or other["anonymous"] != row["anonymous"]:
            status = "grant_mismatch"
        elif other["result"] != row["result"]:
            status = "return_mismatch"
        elif other["fingerprint"] != row["fingerprint"]:
            status = "body_review_required"
        else:
            status = "identical"
        result[key] = status
    return result


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--snapshot", type=Path, default=Path(__file__).with_name("rpc_catalog_snapshot.json"))
    parser.add_argument("--require-identical", action="store_true")
    args = parser.parse_args()
    data = json.loads(args.snapshot.read_text(encoding="utf-8"))
    results = compare(data["production"], data["staging"])
    if not results:
        raise SystemExit("No authenticated production contracts in snapshot")
    for key, value in results.items():
        print(value + ": " + key)
    blocked = sum(v != "identical" for v in results.values())
    print(f"Snapshot {data['observed_date']}: {len(results)} contracts, {blocked} require resolution/review.")
    print("Snapshot only; refresh before release. No live behavior or recovery assertion.")
    return int(args.require_identical and blocked != 0)


if __name__ == "__main__":
    raise SystemExit(main())
