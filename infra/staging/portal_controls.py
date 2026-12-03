"""Export original HTML controls for review, one row per occurrence in DOM order."""
import csv
import sys
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


class Controls(HTMLParser):
    def __init__(self, writer, page):
        super().__init__()
        self.writer = writer
        self.page = page
        self.count = 0

    def handle_starttag(self, tag, attributes):
        attrs = dict(attributes)
        handlers = {key: value for key, value in attributes if key.startswith("on")}
        if tag not in {"a", "button", "form", "input", "select", "textarea"} and not handlers:
            return
        self.count += 1
        self.writer.writerow([self.page, self.count, tag, attrs.get("id"), attrs.get("name"),
            attrs.get("type"), attrs.get("href") or attrs.get("action"),
            " | ".join(f"{event}={action}" for event, action in handlers.items()),
            self.getpos()[0]])


def main():
    writer = csv.writer(sys.stdout, lineterminator="\n")
    writer.writerow(["page", "ordinal", "element", "id", "name", "type", "destination",
                     "inline_handlers", "html_line"])
    for page in sorted(ROOT.glob("*.html")):
        parser = Controls(writer, page.name)
        parser.feed(page.read_text(encoding="utf8"))
        parser.close()


if __name__ == "__main__":
    main()
