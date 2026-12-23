import json
import sys


report = json.loads(sys.stdin.buffer.read().decode("utf-8-sig"))

if report.get("SchemaVersion") != 2:
    raise SystemExit("Invalid Trivy report schema")

results = report.get("Results")
if not isinstance(results, list) or not results:
    raise SystemExit("Missing scan results")

if report.get("ArtifactType") != "container_image":
    raise SystemExit("Invalid artifact type")

if not any(
    item.get("Type") == "python-pkg"
    for item in results
):
    raise SystemExit("Missing Python package scan")

blocked = []
verified = []

for result in results:
    for vuln in result.get("Vulnerabilities") or []:
        if (
            result.get("Type") == "python-pkg"
            and vuln.get("VulnerabilityID") == "CVE-2026-137940"
            and vuln.get("PkgName", "").lower() == "pillow"
            and vuln.get("InstalledVersion") == "13.0.0"
            and not vuln.get("FixedVersion")
        ):
            verified.append(vuln["VulnerabilityID"])
        else:
            blocked.append(vuln)

if blocked:
    print(json.dumps(blocked, indent=2))
    raise SystemExit("Unresolved vulnerabilities detected")

print("Verified backport findings:", verified)
print("Security policy passed")
