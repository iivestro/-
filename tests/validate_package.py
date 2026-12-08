from __future__ import annotations

import json
import re
import subprocess
import tempfile
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
PROD_REF = "oejkeqlqkwdfropylxsv"
STAGING_REF = "sfaatbfiwwbvobpvhwxo"
PROD_KEY = "sb_publishable_Ue8nsJFsLpDLFUgSTB24cw_rckeqWag"
STAGING_KEY = "sb_publishable_CBPPwjIcmVbGK1fr8EHyYg_DlfldbK6"
failures: list[str] = []


def fail(message: str) -> None:
    failures.append(message)


prod_config_path = ROOT / "assets/js/supabase-config.js"
if not prod_config_path.exists():
    fail("production Supabase browser config is missing")
    prod_config = ""
else:
    prod_config = prod_config_path.read_text(encoding="utf-8")
if PROD_REF not in prod_config or PROD_KEY not in prod_config:
    fail("production browser config does not target the production project")
if STAGING_REF in prod_config or STAGING_KEY in prod_config:
    fail("staging connection leaked into production browser config")

pages = sorted(ROOT.glob("*.html"))
for production_page in pages:
    source = production_page.read_text(encoding="utf-8")
    config_tag = '<script src="./assets/js/supabase-config.js"></script>'
    if "@supabase/supabase-js" in source and config_tag not in source:
        fail(f"production Supabase config is not loaded: {production_page.name}")
    if STAGING_REF in source or STAGING_KEY in source:
        fail(f"staging connection leaked into production HTML: {production_page.name}")
    if "balsam-demo/" in source or "hader-preview/" in source:
        fail(f"retired portal referenced: {production_page.name}")
    if "SERVICE_ROLE_KEY" in source or "SUPABASE_SECRET_KEY" in source:
        fail(f"server secret name appears in production HTML: {production_page.name}")
    for href in re.findall(r'<link\b[^>]*\bhref="([^"]+)"', source, re.I):
        relative = href.split("?", 1)[0]
        if relative.startswith(("http://", "https://", "//", "data:")) or not relative.endswith(".css"):
            continue
        if not (ROOT / relative).is_file():
            fail(f"missing stylesheet: {production_page.name} -> {relative}")

manifest = json.loads((ROOT / "manifest.webmanifest").read_text(encoding="utf-8"))
if manifest.get("scope") != "./" or manifest.get("start_url") not in ("./", "./index.html"):
    fail("PWA manifest points outside HADER")
for icon in manifest.get("icons", []):
    if not (ROOT / icon["src"]).is_file():
        fail("PWA icon is missing")
if not (ROOT / "visual/hader-theme.css").is_file():
    fail("shared HADER theme is missing")

for slug in ("emergency-chat", "admin-manage-emergency-doctor"):
    retired = (ROOT / f"supabase/functions/{slug}/index.ts").read_text(encoding="utf-8")
    if "status: 410" not in retired or any(value in retired for value in ("createClient(", ".from(", ".rpc(")):
        fail(f"retired function must reject without data access: {slug}")
for name in ("emergency.html", "emergency-chat.html"):
    retired = (ROOT / name).read_text(encoding="utf-8")
    if "تم إيقاف خدمة طبيب الطوارئ نهائياً" not in retired or re.search(r"<(?:form|script|input|textarea)\\b", retired, re.I):
        fail(f"retired page must not accept data or execute scripts: {name}")

def page_sources(page: Path) -> list[tuple[str, str]]:
    html = page.read_text(encoding="utf-8")
    sources = [(str(page.relative_to(ROOT)), html)]
    script_refs = re.findall(r"""<script\b[^>]*\bsrc\s*=\s*["']([^"']+)""", html, re.I)
    for script_ref in script_refs:
        if script_ref.startswith(("http://", "https://", "//", "data:")):
            continue
        relative = script_ref.split("?", 1)[0].lstrip("/")
        candidate = (ROOT / relative).resolve() if script_ref.startswith("/") else (page.parent / relative).resolve()
        try:
            candidate.relative_to(ROOT.resolve())
        except ValueError:
            fail(f"local script escapes the repository: {page.relative_to(ROOT)} -> {script_ref}")
            continue
        if not candidate.is_file():
            fail(f"local script is missing: {page.relative_to(ROOT)} -> {script_ref}")
            continue
        sources.append((str(candidate.relative_to(ROOT)), candidate.read_text(encoding="utf-8")))
    return sources


patient_page = "\n".join(source for _, source in page_sources(ROOT / "patients.html"))
if not re.search(r"""functions\.invoke\(\s*['"]patient-auth['"]""", patient_page):
    fail("production patient page does not use its patient-auth function")
if re.search(r"""functions\.invoke\(\s*['"]patient-username-auth['"]""", patient_page):
    fail("production patient page calls the retired staging auth function")
if re.search(r"""functions\.invoke\(\s*['"]emergency-chat['"]""", patient_page) or 'data-hader-action="haderGo-emergency"' in patient_page:
    fail("retired patient emergency chat still present")


for tree, html_files in ((ROOT / "supabase/functions", pages),):
    slugs = {p.name for p in tree.iterdir() if p.is_dir()}
    called: set[str] = set()
    for page in html_files:
        for _label, source in page_sources(page):
            called.update(re.findall(r"functions\.invoke\([\x22\x27]([^\x22\x27]+)", source))
            called.update(re.findall(r"/functions/v1/([a-z0-9-]+)", source))
    missing = sorted(called - slugs)
    if missing:
        fail(f"missing {tree.parent.parent.name} function sources: {', '.join(missing)}")

for relative in (
    "sql/visit-services-release.sql",
):
    sql = (ROOT / relative).read_text(encoding="utf-8")
    for feature in ("support", "queue", "nearby", "reminders"):
        if feature not in sql:
            fail(f"{relative} omits {feature}")
    if "cron.schedule" not in sql or "public.v2_visit_reminder_tick()" not in sql:
        fail(f"{relative} does not schedule reminders")

for name in ("00-core.js", "10-patients-appointments.js", "20-doctors.js", "30-representatives-emergency.js", "40-center-management.js"):
    production_script = ROOT / "assets/js/admin" / name
    if not production_script.is_file():
        fail(f"production admin script missing: {name}")

node_errors = []
def check_js(code, description):
    if not code.strip():
        return
    with tempfile.NamedTemporaryFile("w", suffix=".js", encoding="utf-8") as temp:
        temp.write(code)
        temp.flush()
        result = subprocess.run(["node", "--check", temp.name], capture_output=True, text=True)
    if result.returncode:
        node_errors.append(f"{description}: {result.stderr.strip()}")

for page in pages:
    for label, source in page_sources(page):
        if label == str(page.relative_to(ROOT)):
            scripts = re.finditer(r"<script\b([^>]*)>(.*?)</script(?:[ \t\r\n\f/][^>]*)?>", source, re.I | re.S)
            for index, match in enumerate(scripts, start=1):
                attrs, body = match.group(1), match.group(2)
                if re.search(r"\bsrc\s*=", attrs, re.I) or not body.strip():
                    continue
                script_type = re.search(r"\btype\s*=\s*[\x22\x27]([^\x22\x27]+)", attrs, re.I)
                if script_type and script_type.group(1).lower() not in ("text/javascript", "application/javascript", "module"):
                    continue
                check_js(body, f"{label} inline script {index}")
        else:
            code, description = source, f"{label} external script"
            check_js(code, description)

for script in (ROOT / "push-worker.js", ROOT / "tests/load/functional.js", ROOT / "tests/load/smoke.js"):
    with tempfile.NamedTemporaryFile("w", suffix=".mjs", encoding="utf-8") as temp:
        temp.write(script.read_text(encoding="utf-8"))
        temp.flush()
        result = subprocess.run(["node", "--check", temp.name], capture_output=True, text=True)
    if result.returncode:
        failures.append(f"{script.relative_to(ROOT)} syntax: {result.stderr.strip()}")

for name in ("functional.js", "smoke.js"):
    source = (ROOT / "tests/load" / name).read_text(encoding="utf-8")
    if PROD_REF in source or "patient_request_doctor_appointment" in source:
        fail(f"legacy staging safety probe is not isolated and read-only: {name}")

failures.extend(node_errors)

if failures:
    print("FAIL")
    print("\n".join(f"- {item}" for item in failures))
    raise SystemExit(1)

print(f"PASS: {len(pages)} production pages, production/staging API separation, retired service safeguards, feature activation, PWA metadata, and local JavaScript syntax.")

