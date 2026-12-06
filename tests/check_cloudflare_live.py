"""Read-only production smoke test. Never submits forms or uses patient data."""
from html.parser import HTMLParser
import time
from urllib.request import Request, urlopen

ORIGIN = "https://worker.kraram481.workers.dev"


class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.home = False
        self.forms = False
        self.has_html = False
        self.csp = False

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        self.has_html |= tag == "html"
        self.home |= tag == "h1" and attributes.get("id") == "welcome-title"
        self.forms |= tag in ("form", "input", "button")
        self.csp |= tag == "meta" and attributes.get("http-equiv", "").lower() == "content-security-policy"


def check():
    for path in ("/", "/index.html", "/patients.html", "/doctor.html"):
        with urlopen(Request(ORIGIN + path, headers={"User-Agent": "HADER-Release-Check/1.0", "Cache-Control": "no-cache"}), timeout=20) as response:
            assert response.status == 200, path
            assert response.geturl().startswith(ORIGIN + "/"), path
            assert response.headers.get_content_type() == "text/html", path
            assert "attachment" not in response.headers.get("Content-Disposition", "").lower(), path
            assert response.headers.get("X-Frame-Options", "").upper() == "DENY", path
            policies = ", ".join(response.headers.get_all("Content-Security-Policy", []))
            assert "frame-ancestors 'none'" in policies and "script-src" in policies, path
            page = Page()
            page.feed(response.read().decode("utf-8"))
            assert page.has_html and page.csp, path
            assert page.home if path in ("/", "/index.html") else page.forms, path
    with urlopen(ORIGIN + "/assets/css/index-1.css", timeout=20) as response:
        assert response.status == 200 and response.headers.get_content_type() == "text/css"
        assert response.read().strip()
    print("PASS: live home and portal pages serve real HTML; CSP and CSS verified.")


if __name__ == "__main__":
    for attempt in range(8):
        try:
            check()
            break
        except Exception as error:
            print(f"Attempt {attempt + 1}: {error!s}", flush=True)
            if attempt == 7:
                raise
            time.sleep(15)
