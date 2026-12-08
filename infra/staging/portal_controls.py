"""Export original HTML controls for review, one row per occurrence in DOM order."""

import argparse
import csv
import re
import sys
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ACTION = re.compile(
    r"""^\s*(?:["']([\w-]+)["']|([\w-]+)):\s*\[\s*["'](click|input)["']""",
    re.MULTILINE,
)


def bindings(page):
    source = ROOT / "web" / "portals" / "pages" / f"{page.stem}-actions.ts"
    if not source.exists():
        return {}
    pairs = [
        (quoted or bare, event)
        for quoted, bare, event in ACTION.findall(source.read_text(encoding="utf8"))
    ]
    actions = dict(pairs)
    if len(actions) != len(pairs):
        raise ValueError(f"Duplicate portal action declaration in {source.name}")
    return actions


CONTROL_TAGS = {"a", "button", "form", "input", "select", "textarea"}


def is_control(tag, attrs, handlers):
    return tag in CONTROL_TAGS or bool(handlers) or "data-hader-action" in attrs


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
        if not is_control(tag, attrs, handlers):
            return
        self.count += 1
        self.writer.writerow(
            [
                self.page,
                self.count,
                tag,
                attrs.get("id"),
                attrs.get("name"),
                attrs.get("type"),
                attrs.get("href") or attrs.get("action"),
                " | ".join(f"{event}={action}" for event, action in handlers.items()),
                self.getpos()[0],
                action,
                event,
            ]
        )


class TraceMarkup(HTMLParser):
    def __init__(self, source):
        super().__init__()
        self.source = source
        self.insertions = []
        self.line_offsets = [0]
        for match in re.finditer("\n", source):
            self.line_offsets.append(match.end())

    def handle_starttag(self, tag, attributes):
        attrs = dict(attributes)
        if not is_control(tag, attrs, any(key.startswith("on") for key in attrs)):
            return
        line, column = self.getpos()
        tag_text = self.get_starttag_text()
        end = (
            self.line_offsets[line - 1]
            + column
            + len(tag_text)
            - (2 if tag_text.endswith("/>") else 1)
        )
        self.insertions.append(end)

    def traced_source(self):
        chunks = []
        start = 0
        for ordinal, end in enumerate(self.insertions, start=1):
            chunks.append(self.source[start:end])
            chunks.append(f' data-hader-test-control="{ordinal}"')
            start = end
        return "".join(chunks) + self.source[start:]


def instrument(page):
    source = page.read_text(encoding="utf8")
    markup = TraceMarkup(source)
    markup.feed(source)
    markup.close()
    sys.stdout.write(markup.traced_source())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--instrument", choices=[page.name for page in sorted(ROOT.glob("*.html"))])
    args = parser.parse_args()
    if args.instrument:
        instrument(ROOT / args.instrument)
        return
    writer = csv.writer(sys.stdout, lineterminator="\n")
    writer.writerow(
        [
            "page",
            "ordinal",
            "element",
            "id",
            "name",
            "type",
            "destination",
            "inline_handlers",
            "html_line",
            "typescript_action",
            "event",
        ]
    )
    for page in sorted(ROOT.glob("*.html")):
        actions = bindings(page)
        parser = Controls(writer, page.name, actions)
        parser.feed(page.read_text(encoding="utf8"))
        parser.close()
        if unused := actions.keys() - parser.bound:
            raise ValueError(
                f"Portal action has no static control in {page.name}: {sorted(unused)}"
            )


if __name__ == "__main__":
    main()
