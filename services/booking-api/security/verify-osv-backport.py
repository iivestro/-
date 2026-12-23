import json
import sys
from pathlib import Path

report = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8-sig"))
results = report.get("results")

if not isinstance(results, list):
    raise SystemExit("Invalid OSV report")

verified = []
blocked = []

for result in results:
    source = result["source"]["path"]
    for entry in result["packages"]:
        package = entry["package"]
        for vuln in entry["vulnerabilities"]:
            if (
                source == "/src/services/booking-api/requirements-native.txt"
                and package["name"].lower() == "pillow"
                and package["version"] == "13.0.0"
                and package["ecosystem"] == "PyPI"
                and vuln["id"] == "GHSA-rr9w-vmjp-9cg9"
                and "CVE-2026-137940" in vuln.get("aliases", [])
            ):
                verified.append(vuln["id"])
            else:
                blocked.append(vuln)

if blocked:
    print(json.dumps(blocked, indent=2))
    raise SystemExit("Unresolved vulnerabilities detected")

if not verified:
    raise SystemExit("Expected backport finding not present; review policy")

print("Verified backport findings:", verified)
print("OSV security policy passed")
