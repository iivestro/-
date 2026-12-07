"""Classify redacted Gitleaks results using exact historical source, not rule suppression."""
import base64
import json
import re
import subprocess
import sys
from pathlib import Path

# Exact historical test-only findings verified against the source commit.
FIXTURES = {
    ("db185c1c968d57d65a131cf957934c41def07fa7", 15),
    ("cea7f094b2eb1dd67044c1c0365fdd61c50cfdf3", 14),
    ("d83c829bab70e6e7ad71b1d4981dcb8c4de0bd73", 14),
}


def classification(item, source):
    if item.get("RuleID") != "generic-api-key":
        return "review"
    match = item.get("Match", "")
    if item.get("Secret") != "REDACTED" or match.count("REDACTED") != 1:
        return "review"
    prefix, suffix = match.split("REDACTED")
    if not prefix:
        return "review"
    # Match only the redacted assignment's actual historical source lines.
    candidates = re.findall(re.escape(prefix) + r'([^\s"\x27]+?)' + re.escape(suffix)
                           + (r'(?=\s|$)' if not suffix else ""), source)
    if len(candidates) != 1:
        return "review"
    value = candidates[0]
    if re.fullmatch(r"sb_publishable_[A-Za-z0-9_-]{20,}", value):
        return "public_supabase_publishable"
    # Only an explicitly anonymous Supabase JWT can be public. Never exempt service role.
    if re.fullmatch(r"eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+", value):
        try:
            payload = value.split(".")[1]
            decoded = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
            if (decoded.get("iss") == "supabase" and decoded.get("role") == "anon"
                    and re.fullmatch(r"[a-z0-9]{20}", decoded.get("ref", ""))):
                return "public_supabase_anon"
        except (ValueError, TypeError, AttributeError):
            pass
    if (item.get("File") == "services/booking-api/native/tests.py"
            and (item.get("Commit"), item.get("StartLine")) in FIXTURES
            and match == 'self.password = "REDACTED"'
            and value.startswith("Hader-fixture-") and len(value) == 24):
        return "historical_test_only"
    return "review"


def historical_source(item):
    commit, path = item["Commit"], item["File"]
    if not re.fullmatch(r"[0-9a-f]{40}", commit) or not path or ":" in path:
        raise ValueError("Invalid historical location")
    start, end = item["StartLine"], item["EndLine"]
    if not (isinstance(start, int) and isinstance(end, int) and 1 <= start <= end <= start + 20):
        raise ValueError("Invalid historical range")
    data = subprocess.check_output(["git", "show", commit + ":" + path], stderr=subprocess.DEVNULL)
    lines = data.decode("utf-8").splitlines()
    return "\n".join(lines[start-1:end])


def main():
    report = Path(sys.argv[1])
    findings = json.loads(report.read_text())
    if not isinstance(findings, list):
        raise ValueError("Invalid report")
    results = []
    for item in findings:
        try:
            status = classification(item, historical_source(item))
        except (ValueError, KeyError, TypeError, subprocess.CalledProcessError):
            status = "review"
        results.append({"fingerprint": item["Fingerprint"], "file": item["File"],
                        "line": item["StartLine"], "classification": status})
    Path(sys.argv[2]).write_text(json.dumps(results, indent=2) + "\n")
    counts = {}
    for item in results:
        label = item["classification"]
        counts[label] = counts.get(label, 0) + 1
    print("Raw Gitleaks findings:", len(findings), "Classification:", counts)
    print("Public client keys still require correct access policies. No secret values printed.")
    return int(any(item["classification"] == "review" for item in results))


if __name__ == "__main__":
    raise SystemExit(main())
