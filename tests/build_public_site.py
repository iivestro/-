"""Build a public-only deployable site from verified TypeScript runtime outputs."""
from html.parser import HTMLParser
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
    manifest = json.loads((SITE / "manifest.webmanifest").read_text(encoding="utf-8"))
    for icon in manifest.get("icons", []):
        target = SITE / icon["src"]
        if not target.resolve().is_relative_to(SITE) or not target.is_file():
            raise ValueError("Missing public manifest icon")
    print(f"PASS: {len(pages)} pages, {len(files)} verified public assets; no backend, test or source tree published.")


if __name__ == "__main__":
    main()
