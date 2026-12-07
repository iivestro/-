"""Build a public-only deployable site from verified TypeScript runtime outputs."""
from html.parser import HTMLParser
import base64
import hashlib
from html import escape
import re
import json
from pathlib import Path, PurePosixPath
import shutil
import subprocess
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[1]
PORTALS = ROOT / "web/portals"
SITE = ROOT / "_site"
PUBLIC_DIRS = {"assets", "visual", "app-icons"}
STATIC_SUFFIXES = {".css", ".png", ".webp", ".svg", ".jpg", ".jpeg", ".ico",
                   ".gif", ".avif", ".woff", ".woff2", ".ttf", ".otf"}
ROOT_STATIC = {"manifest.webmanifest", "favicon.ico", "robots.txt", "CNAME", ".nojekyll"}


def public_runtime(name):
    path = PurePosixPath(name)
    return (len(path.parts) == 1 or path.parts[0] in PUBLIC_DIRS) and path.suffix == ".js"


def tracked_public_assets():
    tracked = subprocess.check_output(["git", "ls-files", "-z"], cwd=ROOT).decode().split("\0")
    for name in tracked:
        if not name:
            continue
        path = PurePosixPath(name)
        if len(path.parts) == 1 and (path.suffix == ".html" or name in ROOT_STATIC):
            yield name
        elif path.parts[0] in PUBLIC_DIRS and path.suffix.lower() in STATIC_SUFFIXES:
            yield name


def copy_public(name):
    source = ROOT / name
    if source.is_symlink() or not source.is_file() or not source.resolve().is_relative_to(ROOT):
        raise ValueError(f"Invalid public asset: {name}")
    target = SITE / name
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, target)


class LocalAssets(HTMLParser):
    def __init__(self, page):
        super().__init__()
        self.page = page

    def handle_starttag(self, tag, attrs):
        refs = dict(attrs)
        if tag in ("script", "img", "source", "audio", "video"):
            reference = refs.get("src")
        elif tag == "link":
            reference = refs.get("href")
        elif tag == "a" and urlsplit(refs.get("href") or "").path.endswith(".html"):
            reference = refs.get("href")
        else:
            return
        if not reference:
            return
        url = urlsplit(reference)
        if url.scheme or url.netloc or not url.path:
            return
        relative = unquote(url.path)
        if relative.startswith("/-/"):
            relative = relative[3:]
            target = SITE / relative
        elif relative.startswith("/"):
            target = SITE / relative.lstrip("/")
        else:
            target = self.page.parent / relative
        if not target.resolve().is_relative_to(SITE) or not target.is_file():
            raise ValueError(f"{self.page.name}: missing public asset {reference}")



SDK_URL = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/dist/umd/supabase.js"
SDK_INTEGRITY = "sha384-A97u3Qnt9GZHURO9YJZRe7VQgGUeFzcv6I1oIGnUTxQrCxnpQMwR0/G8F2zt9abZ"
PRODUCTION_API = "https://oejkeqlqkwdfropylxsv.supabase.co"
PRODUCTION_SOCKET = "wss://oejkeqlqkwdfropylxsv.supabase.co"


def protect_page(page):
    """Hash the exact published script bytes, not TypeScript sources or stale outputs."""
    html = page.read_text(encoding="utf-8")
    hashes = set()
    if page.name in {"patients.html", "admin.html", "medical-center.html"}:
        # Load the fixed offers module as an integrity-checked entry point.
        # Its exported factory is also registered for these packaged pages.
        html, count = re.subn(r"</body\s*>", '<script type="module" src="./visual/portal-offers.js?v=3"></script>\\n</body>', html, count=1, flags=re.I)
        if count != 1:
            raise ValueError(f"{page.name}: missing body for offers module")

    def protect_script(match):
        attrs = match[1]
        src = re.search(r'\bsrc="([^"]+)"', attrs)
        if not src or match[2].strip():
            raise ValueError(f"{page.name}: unexpected inline script")
        url = urlsplit(src[1])
        if url.scheme or url.netloc:
            if src[1] != SDK_URL or f'integrity="{SDK_INTEGRITY}"' not in attrs:
                raise ValueError(f"{page.name}: unapproved external script")
            digest = SDK_INTEGRITY
        else:
            if re.search(r'\bintegrity\s*=', attrs, re.I):
                raise ValueError(f"{page.name}: unexpected preexisting local integrity")
            target = SITE / unquote(url.path.removeprefix("./"))
            if not target.resolve().is_relative_to(SITE) or not target.is_file():
                raise ValueError(f"{page.name}: missing trusted script")
            digest = "sha384-" + base64.b64encode(hashlib.sha384(target.read_bytes()).digest()).decode("ascii")
            attrs += f' integrity="{digest}"'
        hashes.add("'" + digest + "'")
        return f"<script{attrs}></script>"

    html = re.sub(r"<script\b([^>]*)>([\s\S]*?)</script(?:[ \t\r\n\f/][^>]*)?>", protect_script, html, flags=re.I)
    retired = page.name in {"emergency.html", "emergency-chat.html"}
    if retired and hashes:
        raise ValueError(f"{page.name}: retired service must not load scripts")
    if not retired and not hashes:
        raise ValueError(f"{page.name}: missing script inventory")
    policy = "; ".join((
        "default-src 'none'",
        # Every entry point, including the offers module, is integrity-checked.
        # No script origin allowlist or unsafe-inline/unsafe-eval is introduced.
        "script-src 'none'" if retired else "script-src 'strict-dynamic' " + " ".join(sorted(hashes)),
        "script-src-attr 'none'",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'none'" if retired else "form-action 'self'",
        "connect-src 'none'" if retired else f"connect-src 'self' {PRODUCTION_API} {PRODUCTION_SOCKET}",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' https: data: blob:",
        "font-src 'self' data:",
        "worker-src 'self'",
        "manifest-src 'self'",
        "upgrade-insecure-requests",
    ))
    if re.search(r"http-equiv\s*=\s*[\"']content-security-policy", html, re.I):
        raise ValueError(f"{page.name}: duplicate CSP")
    metadata = (
        '\n<meta http-equiv="Content-Security-Policy" content="' + escape(policy, quote=True) + '">\n'
        '<meta name="referrer" content="no-referrer">\n'
    )
    html, count = re.subn(r"<head\b[^>]*>", lambda m: m[0] + metadata, html, count=1, flags=re.I)
    if count != 1:
        raise ValueError(f"{page.name}: missing document head")
    page.write_text(html, encoding="utf-8")


def write_cloudflare_headers(pages):
    """Use the tested HTML policy for real HTTP headers on Workers static assets."""
    rules = [
        "/*",
        "  X-Content-Type-Options: nosniff",
        "  X-Frame-Options: DENY",
        "  Referrer-Policy: no-referrer",
        "  Strict-Transport-Security: max-age=31536000",
        "  Permissions-Policy: camera=(), microphone=(), geolocation=(self)",
        "  Content-Security-Policy: frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
        "",
    ]

    class Policy(HTMLParser):
        value = None

        def handle_starttag(self, tag, attrs):
            fields = dict(attrs)
            if tag == "meta" and fields.get("http-equiv", "").lower() == "content-security-policy":
                if self.value is not None:
                    raise ValueError("Duplicate content security policy")
                self.value = fields["content"]

    for page in pages:
        parser = Policy()
        parser.feed(page.read_text(encoding="utf-8"))
        if not parser.value:
            raise ValueError(f"{page.name}: missing CSP metadata")
        # Multiple CSP header values are enforced together by browsers.
        # Keep the hash list separate from other directives for Cloudflare's
        # 2000-character limit on individual _headers lines.
        directives = parser.value.split("; ")
        scripts = [item for item in directives if item.startswith("script-src ")]
        other = [item for item in directives if not item.startswith("script-src ")
                 and not item.startswith("default-src ")]
        if len(scripts) != 1:
            raise ValueError(f"{page.name}: invalid script policy")
        # default-src belongs only to the HTML policy: a separate HTTP policy
        # containing default-src 'none' would otherwise block trusted scripts.
        # Cloudflare serves index.html at / and canonicalizes other .html pages.
        routes = ["/", "/index.html"] if page.name == "index.html" else ["/" + page.name, "/" + page.stem]
        for route in routes:
            rules.extend([route, "  Content-Type: text/html; charset=utf-8",
                          "  Content-Security-Policy: " + scripts[0],
                          "  Content-Security-Policy: " + "; ".join(other), ""])
    if any(len(line) > 2000 for line in rules):
        raise ValueError("Cloudflare header rule exceeds maximum line length")
    (SITE / "_headers").write_text("\n".join(rules) + "\n", encoding="utf-8")
    # Native HTML handling serves / directly; no proxy rewrite is needed.


def main():
    if SITE.exists() or SITE.is_symlink():
        raise ValueError("Use a clean checkout without an existing _site directory")
    runtime = json.loads(subprocess.check_output(["node", "build.mts", "--outputs"], cwd=PORTALS))
    files = set(tracked_public_assets()) | {name for name in runtime if public_runtime(name)}
    SITE.mkdir()
    for name in sorted(files):
        copy_public(name)
    (SITE / ".nojekyll").touch()
    pages = sorted(SITE.glob("*.html"))
    if len(pages) != len(list(ROOT.glob("*.html"))) or not (SITE / "index.html").is_file():
        raise ValueError("Incomplete public page inventory")
    for page in pages:
        LocalAssets(page).feed(page.read_text(encoding="utf-8"))
        protect_page(page)
    if "--cloudflare" in __import__("sys").argv:
        write_cloudflare_headers(pages)
    manifest = json.loads((SITE / "manifest.webmanifest").read_text(encoding="utf-8"))
    for icon in manifest.get("icons", []):
        target = SITE / icon["src"]
        if not target.resolve().is_relative_to(SITE) or not target.is_file():
            raise ValueError("Missing public manifest icon")
    print(f"PASS: {len(pages)} pages, {len(files)} verified public assets; no backend, test or source tree published.")


if __name__ == "__main__":
    main()
