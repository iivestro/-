"""Inventory literal and dynamic Supabase call sites from strict portal sources."""

import ast
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DEST = Path(__file__).with_name("portal-contracts.json")
CALL = re.compile(
    r"""(?:\.(?P<method>from|rpc|invoke)\s*\(\s*|\bhaderServiceRpc\s*\(\s*\w+\s*,\s*)(?P<argument>["'][\w-]+["']|[^\n,)]{0,120})"""
)
references = defaultdict(set)
for source in sorted((ROOT / "web/portals").rglob("*.ts")):
    if source.name.endswith(".d.ts") or "node_modules" in source.parts:
        continue
    code = source.read_text()
    for match in CALL.finditer(code):
        argument = match["argument"].strip()
        if (
            not argument
            or argument.startswith(("Array.", "new ", "{", "["))
            or code[max(0, match.start() - 5) : match.start()].endswith("Array")
        ):
            continue
        # Preserve the existing inventory key for the conditional booking RPC pair.
        argument = argument.replace("'", '"')
        if argument.startswith('kind === "center"'):
            argument = 'kind === "center"'
        key = argument.strip('"') if argument.startswith('"') else "dynamic: " + argument
        references[(match["method"] or "rpc") + "/" + key].add(str(source.relative_to(ROOT)))
# Gateway action envelopes are validated independently of their common RPC name.
for mod, names in {
    "admin_services": ["FIELDS"],
    "clinical_services": ["REP_ACTIONS", "EMERGENCY_ACTIONS"],
    "visit_services": ["ACTIONS"],
    "home_services": ["PATIENT_ACTIONS", "PROVIDER_ACTIONS"],
}.items():
    file = ROOT / f"services/booking-api/booking/{mod}.py"
    for node in ast.parse(file.read_text()).body:
        if (
            isinstance(node, ast.Assign)
            and isinstance(node.targets[0], ast.Name)
            and node.targets[0].id in names
        ):
            for key in node.value.keys:
                references["action/" + key.value].add(str(file.relative_to(ROOT)))
# Evidence establishes a tested behaviour, not replacement of every operation at a call site.
evidence_path = DEST.with_name("portal-contract-evidence.json")
evidence = json.loads(evidence_path.read_text())
covered = set()
for row in evidence:
    if row["scope"] not in {
        "original_browser",
        "independent_browser",
        "independent_api",
        "independent_html",
    }:
        raise SystemExit(f"Unknown portal test scope: {row['scope']}")
    if not row["paths"] or not all(
        path.startswith(
            ("/v2/", "/functions/v1/", "/portal/", "/doctor-portraits/", "/center-portraits/")
        )
        or path in {"/patients.html", "/admin-doctor-photos.html"}
        for path in row["paths"]
    ):
        raise SystemExit("Portal evidence must name its independent routes.")
    filename, _, test = row["test"].partition("::")
    source = ROOT / filename
    if not source.is_file() or (test and f"def {test}(" not in source.read_text()):
        raise SystemExit(f"Missing portal evidence test: {row['test']}")
    for contract in row["contracts"]:
        if contract not in references or contract in covered:
            raise SystemExit(f"Unknown or duplicate portal evidence: {contract}")
        covered.add(contract)
result = (
    json.dumps({k: sorted(v) for k, v in sorted(references.items())}, ensure_ascii=False, indent=2)
    + "\n"
)
if "--check" in sys.argv:
    if DEST.read_text() != result:
        raise SystemExit(
            "Portal inventory drift: regenerate the inventory and review feature parity."
        )
else:
    DEST.write_text(result)
print(len(references), "portal dependencies and gateway actions")

print(
    len(covered),
    "contracts with scoped test references;",
    len(references) - len(covered),
    "without evidence in this register",
)


if "--report" in sys.argv:
    print()
    print("| Test scope | Contracts with evidence |")
    print("| --- | ---: |")
    for scope in sorted({row["scope"] for row in evidence}):
        count = sum(len(row["contracts"]) for row in evidence if row["scope"] == scope)
        print(f"| {scope} | {count} |")
    print()
    print("<details><summary>Contracts without scoped evidence</summary>")
    print()
    for contract in sorted(references.keys() - covered):
        print(f"- `{contract}`")
    print()
    print("</details>")
