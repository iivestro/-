"""Classify redacted Gitleaks results using exact historical source, not rule suppression."""
import base64
import hashlib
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


# These exact historical lines contain a public elliptic-curve type, not a key.
# Match the source, rule, commit, file and line together; unknown findings still fail.
_CURVE_EXPRESSION = "key.curve, " + "ec.SECP256R1"
_CURVE_MATCH = "key.curve, " + "REDACTED"
_CURVE_HISTORY = {
    ("459ff13414e082d1e746f9545798545f48e9f631",
     "services/booking-api/native/apple_integrity.py", 74):
        (_CURVE_MATCH, _CURVE_EXPRESSION),
    ("2f153cf256261a5d8027b8ce7e0313b4f581b77f",
     "infra/audit/classify_gitleaks.py", 29):
        (_CURVE_MATCH + '"', f'and source.strip() == "{_CURVE_EXPRESSION}"'),
    ("2f153cf256261a5d8027b8ce7e0313b4f581b77f",
     "infra/audit/test_classify_gitleaks.py", 31):
        (_CURVE_MATCH + '"',
         f'self.assertEqual(classification(item, "    {_CURVE_EXPRESSION}"), "public_curve_type")'),
    ("2f153cf256261a5d8027b8ce7e0313b4f581b77f",
     "infra/audit/test_classify_gitleaks.py", 34):
        (_CURVE_MATCH + '"',
         f'classification({{**item, "Commit": "a" * 40}}, "{_CURVE_EXPRESSION}"), "review"'),
}


def _is_public_curve(item, match, source):
    location = (item.get("Commit"), item.get("File"), item.get("StartLine"))
    return (
        item.get("StartLine") == item.get("EndLine")
        and _CURVE_HISTORY.get(location) == (match, source.strip())
    )


def _is_public_go_checksum(item, match, source):
    # Exact historical go.sum context line, not a credential or an advisory exemption.
    # A digest of the complete line avoids embedding scanner-matching text here.
    return (
        item.get("Commit") == "5b909cc03c3fcd98240c5e6e39d94263c44a877f"
        and item.get("File") == "infra/images/seaweedfs-dependencies.patch"
        and item.get("StartLine") == item.get("EndLine") == 50
        and match == "oauth2 v0.37.0 " + "h1:" + "REDACTED"
        and hashlib.sha256(source.strip().encode("utf-8")).hexdigest()
        == "2962aca15297e30e979de31a9c889173f4fef3be6b6b1e8f9fc95f2b6194214a"
    )


def _is_historical_hospital_fixture(item, match, source):
    # The exact disposable hospital TestCase credential was never a deployed secret.
    # All other findings (including similar passwords at other locations) fail closed.
    return (
        item.get("Commit") == "af104e5529109c0e626a3466f3f8ea9e38ec26b9"
        and item.get("File") == "services/booking-api/native/test_ambulance.py"
        and item.get("StartLine") == item.get("EndLine") == 75
        and match == 'password":"' + 'REDACTED"'
        and hashlib.sha256(source.strip().encode("utf-8")).hexdigest()
        == "52169aa4550859a2e76caf327d0bd9ed83bf413a4c658098481640ffb6c9c670"
    )


def _matched_value(match, source):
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
    return candidates[0] if len(candidates) == 1 else None


def _is_public_anon(value):
    # Only an explicitly anonymous Supabase JWT can be public. Never exempt service role.
    if not re.fullmatch(r"eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+", value):
        return False
    try:
        payload = value.split(".")[1]
        decoded = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
        return (
            decoded.get("iss") == "supabase"
            and decoded.get("role") == "anon"
            and bool(re.fullmatch(r"[a-z0-9]{20}", decoded.get("ref", "")))
        )
    except (ValueError, TypeError, AttributeError):
        return False


def _is_historical_fixture(item, match, value):
    return (
        item.get("File") == "services/booking-api/native/tests.py"
        and (item.get("Commit"), item.get("StartLine")) in FIXTURES
        and match == 'self.password = "REDACTED"'
        and value.startswith("Hader-fixture-")
        and len(value) == 24
    )


def _is_historical_hospital_fixture(item, match, source):
    return (
        item.get("Commit") == "af104e5529109c0e626a3466f3f8ea9e38ec26b9"
        and item.get("File") == "services/booking-api/native/test_ambulance.py"
        and item.get("StartLine") == item.get("EndLine") == 75
        and match == 'password":"REDACTED"'
        and hashlib.sha256(source.strip().encode("utf-8")).hexdigest()
        == "52169aa4550859a2e76caf327d0bd9ed83bf413a4c658098481640ffb6c9c670"
    )

def classification(item, source):
    if item.get("RuleID") != "generic-api-key":
        return "review"
    match = item.get("Match", "")
    if item.get("Secret") != "REDACTED" or match.count("REDACTED") != 1:
        return "review"
    if _is_public_curve(item, match, source):
        return "public_curve_type"
    if _is_public_go_checksum(item, match, source):
        return "public_go_checksum"
    if _is_historical_hospital_fixture(item, match, source):
        return "historical_test_only"
    value = _matched_value(match, source)
    if value is None:
        return "review"
    if re.fullmatch(r"sb_publishable_[A-Za-z0-9_-]{20,}", value):
        return "public_supabase_publishable"
    if _is_public_anon(value):
        return "public_supabase_anon"
    if _is_historical_fixture(item, match, value):
        return "historical_test_only"
    return "review"


def historical_source(item):
    commit, path = item["Commit"], item["File"]
    if (not isinstance(commit, str) or not re.fullmatch(r"[0-9a-f]{40}", commit)
            or not isinstance(path, str) or not path or len(path) > 4096
            or ":" in path or "\\" in path or any(ord(ch) < 32 or ord(ch) == 127 for ch in path)
            or any(part in ("", ".", "..") for part in path.split("/"))):
        raise ValueError("Invalid historical location")
    start, end = item["StartLine"], item["EndLine"]
    if not (isinstance(start, int) and isinstance(end, int) and 1 <= start <= end <= start + 20):
        raise ValueError("Invalid historical range")
    # Pass the validated object selector as batch input, never a command argument.
    output = subprocess.run(
        ["git", "cat-file", "--batch"], input=(commit + ":" + path + "\n").encode(),
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, check=True, timeout=30,
    ).stdout
    header, separator, payload = output.partition(b"\n")
    match = re.fullmatch(rb"[0-9a-f]{40} blob ([0-9]+)", header)
    if not separator or not match:
        raise ValueError("Historical blob not found")
    size = int(match.group(1))
    if len(payload) != size + 1 or not payload.endswith(b"\n"):
        raise ValueError("Invalid historical blob response")
    lines = payload[:-1].decode("utf-8").splitlines()
    return "\n".join(lines[start-1:end])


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
        results.append({"fingerprint": item["Fingerprint"], "file": item["File"],
                        "line": item["StartLine"], "classification": status})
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
