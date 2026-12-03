"""Export original HTML controls for review, one row per occurrence in DOM order."""
import csv
import re
import sys
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ACTION = re.compile(r'^\s*"([^"]+)":\s*\["(click|input)"', re.MULTILINE)


def bindings(page):
    source = ROOT / "web" / "portals" / "pages" / f"{page.stem}-actions.ts"
    if not source.exists():
        return {}
    pairs = ACTION.findall(source.read_text(encoding="utf8"))
    actions = dict(pairs)
    if len(actions) != len(pairs):
        raise ValueError(f"Duplicate portal action declaration in {source.name}")
    return actions


class Controls(HTMLParser):
    def __init__(self, writer, page, actions):
        super().__init__()
        self.writer = writer
        self.page = page
        self.count = 0
        self.actions = actions
        self.bound = set()

    def handle_starttag(self, tag, attributes):
        attrs = dict(attributes)
        handlers = {key: value for key, value in attributes if key.startswith("on")}
        action = attrs.get("data-hader-action")
        event = None
        if action:
            if action not in self.actions:
                raise ValueError(f"Unbound action in {self.page}:{self.getpos()[0]}: {action}")
            event = self.actions[action]
            self.bound.add(action)
        if tag not in {"a", "button", "form", "input", "select", "textarea"} and not handlers and not action:
            return
        self.count += 1
        self.writer.writerow([self.page, self.count, tag, attrs.get("id"), attrs.get("name"),
            attrs.get("type"), attrs.get("href") or attrs.get("action"),
            " | ".join(f"{event}={action}" for event, action in handlers.items()),
            self.getpos()[0], action, event])


def main():
    writer = csv.writer(sys.stdout, lineterminator="\n")
    writer.writerow(["page", "ordinal", "element", "id", "name", "type", "destination",
                     "inline_handlers", "html_line", "typescript_action", "event"])
    for page in sorted(ROOT.glob("*.html")):
        actions = bindings(page)
        parser = Controls(writer, page.name, actions)
        parser.feed(page.read_text(encoding="utf8"))
        parser.close()
        if unused := actions.keys() - parser.bound:
            raise ValueError(f"Portal action has no static control in {page.name}: {sorted(unused)}")


if __name__ == "__main__":
    main()
