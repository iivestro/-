"""Review every ZAP alert; retain raw reports and block non-informational findings."""

import json
import sys


def main():
    report = json.load(sys.stdin)
    sites = report.get("site")
    if not isinstance(sites, list) or not sites:
        raise ValueError("No scanned ZAP site")
    total = 0
    actionable = 0
    for site in sites:
        if not isinstance(site.get("alerts"), list):
            raise ValueError("Missing ZAP alerts")
        for alert in site["alerts"]:
            total += 1
            plugin = str(alert.get("pluginid"))
            risk = str(alert.get("riskcode"))
            # Explicitly report informational session detection and intentional
            # non-storable medical responses. Never exempt Low/Medium/High risks.
            expected = risk == "0" and plugin in {"10015", "10049", "10112"}
            if plugin == "10049" and expected:
                instances = alert.get("instances", [])
                expected = bool(instances) and all(
                    "no-store" in item.get("evidence", "").lower() for item in instances
                )
            if plugin == "10015" and expected:
                # The medical application deliberately forbids caching. Verify exact evidence.
                instances = alert.get("instances", [])
                expected = bool(instances) and all(
                    {part.strip().lower() for part in item.get("evidence", "").split(",")}
                    == {"private", "no-store"}
                    for item in instances
                )
            if not expected:
                actionable += 1
            print(
                plugin,
                alert.get("name"),
                "expected informational" if expected else "requires review",
            )
    print("Raw alerts:", total, "Unresolved alerts:", actionable)
    return int(actionable != 0)


if __name__ == "__main__":
    raise SystemExit(main())
