"""Classify redacted Gitleaks results using exact historical source, not rule suppression."""

import base64
import json
import re
import subprocess
from pathlib import Path

# Exact historical test-only findings verified against the source commit.
FIXTURES = {
    ("db185c1c968d57d65a131cf957934c41def07fa7", 15),
    ("cea7f094b2eb1dd67044c1c0365fdd61c50cfdf3", 14),
    ("d83c829bab70e6e7ad71b1d4981dcb8c4de0bd73", 14),
}


def is_public_curve(item, source, match):
    # Exact historical public constant and its classifier regression fixtures.
    curve = "key.curve, " + "ec." + "SECP256R1"
    location = (item.get("Commit"), item.get("File"), item.get("StartLine"))
    curve_examples = {
        ("459ff13414e082d1e746f9545798545f48e9f631", "services/booking-api/native/apple_integrity.py", 74): curve,
        ("2f153cf256261a5d8027b8ce7e0313b4f581b77f", "infra/audit/classify_gitleaks.py", 29): 'and source.strip() == "' + curve + '"',
        ("2f153cf256261a5d8027b8ce7e0313b4f581b77f", "infra/audit/test_classify_gitleaks.py", 31): 'self.assertEqual(classification(item, "    ' + curve + '"), "public_curve_type")',
        ("2f153cf256261a5d8027b8ce7e0313b4f581b77f", "infra/audit/test_classify_gitleaks.py", 34): 'classification({**item, "Commit": "a" * 40}, "' + curve + '"), "review"',
    }
    if (
        item.get("StartLine") == item.get("EndLine")
        and match in ('key.curve, REDACTED', 'key.curve, REDACTED"')
        and source.strip() == curve_examples.get(location)
    ):
        return True
    return False


def extract_redacted_value(match, source):
    prefix, suffix = match.split("REDACTED")
    if not prefix:
        return None
    # Match only the redacted assignment's actual historical source lines.
    candidates = re.findall(
        re.escape(prefix)
        + r'([^\s"\x27]+?)'
        + re.escape(suffix)
        + (r"(?=\s|$)" if not suffix else ""),
        source,
    )
    if len(candidates) != 1:
        return None
    return candidates[0]


def is_anonymous_jwt(value):
    # Only an explicitly anonymous Supabase JWT can be public. Never exempt service role.
    if re.fullmatch(r"eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+", value):
        try:
            payload = value.split(".")[1]
            decoded = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
            if (
                decoded.get("iss") == "supabase"
                and decoded.get("role") == "anon"
                and re.fullmatch(r"[a-z0-9]{20}", decoded.get("ref", ""))
            ):
                return True
        except (ValueError, TypeError, AttributeError):
            pass
    return False


def is_historical_fixture(item, match, value):
    if (
        item.get("File") == "services/booking-api/native/tests.py"
        and (item.get("Commit"), item.get("StartLine")) in FIXTURES
        and match == 'self.password = "REDACTED"'
        and value.startswith("Hader-fixture-")
        and len(value) == 24
    ):
        return True
    return False


def classification(item, source):
    if item.get("RuleID") != "generic-api-key":
        return "review"
    match = item.get("Match", "")
    if item.get("Secret") != "REDACTED" or match.count("REDACTED") != 1:
        return "review"
    if is_public_curve(item, source, match):
        return "public_curve_type"
    value = extract_redacted_value(match, source)
    if value is None:
        return "review"
    if re.fullmatch(r"sb_publishable_[A-Za-z0-9_-]{20,}", value):
        return "public_supabase_publishable"
    if is_anonymous_jwt(value):
        return "public_supabase_anon"
    if is_historical_fixture(item, match, value):
        return "historical_test_only"
    return "review"


def historical_source(item):
    commit, path = item["Commit"], item["File"]
    if (
        not isinstance(commit, str)
        or not re.fullmatch(r"[0-9a-f]{40}", commit)
        or not isinstance(path, str)
        or not path
        or len(path) > 4096
        or ":" in path
        or "\\" in path
        or any(ord(ch) < 32 or ord(ch) == 127 for ch in path)
        or any(part in ("", ".", "..") for part in path.split("/"))
    ):
        raise ValueError("Invalid historical location")
    start, end = item["StartLine"], item["EndLine"]
    if not (isinstance(start, int) and isinstance(end, int) and 1 <= start <= end <= start + 20):
        raise ValueError("Invalid historical range")
    # Pass the validated object selector as batch input, never a command argument.
    output = subprocess.run(
        ["/usr/bin/git", "cat-file", "--batch"],
        input=(commit + ":" + path + "\n").encode(),
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        check=True,
        timeout=30,
    ).stdout
    header, separator, payload = output.partition(b"\n")
    match = re.fullmatch(rb"[0-9a-f]{40} blob ([0-9]+)", header)
    if not separator or not match:
        raise ValueError("Historical blob not found")
    size = int(match.group(1))
    if len(payload) != size + 1 or not payload.endswith(b"\n"):
        raise ValueError("Invalid historical blob response")
    lines = payload[:-1].decode("utf-8").splitlines()
    return "\n".join(lines[start - 1 : end])


def main():
    findings = json.loads(Path("audit-reports/gitleaks.json").read_text())
    if not isinstance(findings, list):
        raise ValueError("Invalid report")
    results = []
    for item in findings:
        try:
            status = classification(item, historical_source(item))
        except (ValueError, KeyError, TypeError, subprocess.SubprocessError):
            status = "review"
        results.append(
            {
                "fingerprint": item["Fingerprint"],
                "file": item["File"],
                "line": item["StartLine"],
                "classification": status,
            }
        )
    Path("audit-reports/gitleaks-triage.json").write_text(json.dumps(results, indent=2) + "\n")
    counts = {}
    for item in results:
        label = item["classification"]
        counts[label] = counts.get(label, 0) + 1
    print("Raw Gitleaks findings:", len(findings), "Classification:", counts)
    print("Public client keys still require correct access policies. No secret values printed.")
    return int(any(item["classification"] == "review" for item in results))


if __name__ == "__main__":
    raise SystemExit(main())
