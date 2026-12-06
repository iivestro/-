"""Create a redirect-only GitHub Pages artifact; never modify the Cloudflare package."""
from html import escape
from pathlib import Path
from urllib.parse import quote

ORIGIN = "https://worker.kraram481.workers.dev"
SOURCE = Path("_site")
TARGET = Path("_legacy_redirect")


def redirect_document(destination):
    url = escape(destination, quote=True)
    return (
        '<!doctype html>\n<html lang="ar" dir="rtl"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1">'
        '<meta name="referrer" content="no-referrer">'
        '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; base-uri \'none\'; form-action \'none\'">'
        f'<link rel="canonical" href="{url}">'
        f'<meta http-equiv="refresh" content="0; url={url}">'
        '<title>حاضر | الرابط الرسمي</title></head>'
        f'<body><p>انتقلت منصة حاضر إلى رابطها الرسمي الجديد.</p><a href="{url}" rel="noreferrer">فتح حاضر</a></body></html>\n'
    )


def main():
    if not (SOURCE / "index.html").is_file() or TARGET.exists() or TARGET.is_symlink():
        raise ValueError("A verified public package and a clean redirect directory are required")
    TARGET.mkdir()
    for page in sorted(SOURCE.glob("*.html")):
        destination = ORIGIN + ("/" if page.name == "index.html" else "/" + quote(page.name))
        (TARGET / page.name).write_text(redirect_document(destination), encoding="utf-8")
    (TARGET / "404.html").write_text(redirect_document(ORIGIN + "/"), encoding="utf-8")
    (TARGET / ".nojekyll").touch()
    assert set(p.name for p in TARGET.iterdir()) == {p.name for p in SOURCE.glob("*.html")} | {"404.html", ".nojekyll"}
    for p in TARGET.glob("*.html"):
        content = p.read_text(encoding="utf-8")
        assert 'http-equiv="refresh" content="0; url=https://worker.kraram481.workers.dev/' in content
        assert "<script" not in content and "name=\"referrer\" content=\"no-referrer\"" in content
    print("PASS: redirect-only artifact, fixed trusted destination, no scripts or credentials.")


if __name__ == "__main__":
    main()
