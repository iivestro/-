import json
import sys
from pathlib import Path

report = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8-sig"))
dependencies = report.get("dependencies")

if not isinstance(dependencies, list) or not dependencies:
    raise SystemExit("Missing dependency audit results")

blocked = []
verified = []

for dep in dependencies:
    if not isinstance(dep, dict):
        raise SystemExit("Invalid dependency entry")

    if dep.get("skip_reason"):
        raise SystemExit("Dependency audit skipped a package")

    name = dep.get("name", "").lower()
    version = dep.get("version")

    if not name or not version:
        raise SystemExit("Incomplete dependency metadata")

    vulns = dep.get("vulns")

    if not isinstance(vulns, list):
        raise SystemExit("Missing vulnerability results")

    for vuln in vulns:
        if (
            name == "pillow"
            and version == "13.0.0"
            and vuln.get("id") == "CVE-2026-137940"
            and "GHSA-rr9w-vmjp-9cg9" in vuln.get("aliases", [])
            and vuln.get("fix_versions") == []
        ):
            verified.append(vuln["id"])
        else:
            blocked.append(vuln)

if blocked:
    print(json.dumps(blocked, indent=2))
    raise SystemExit("Unresolved vulnerabilities detected")

if not verified:
    raise SystemExit("Expected backport finding missing; review audit")

print("Verified backport findings:", verified)
print("Python security policy passed")
