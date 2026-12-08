"""Public portal directory. The catalog contains only public navigation metadata."""

import ctypes
import json
import sqlite3
from pathlib import Path
from urllib.parse import parse_qs

ROOT = Path(__file__).resolve().parent
MODEL = ctypes.CDLL(str(ROOT / "rank.so"))
MODEL.similarity.argtypes = [ctypes.c_int] * 3
MODEL.similarity.restype = ctypes.c_double
DB = (ROOT / "directory.sqlite").as_uri() + "?mode=ro&immutable=1"


def related(page):
    with sqlite3.connect(DB, uri=True) as db:
        rows = db.execute("SELECT path, title, tags FROM portals ORDER BY path").fetchall()
    tags = {path: set(words.split()) for path, _, words in rows}
    if page not in tags:
        return None
    origin = tags[page]
    ranked = []
    for path, title, _ in rows:
        if path == page:
            continue
        target = tags[path]
        score = MODEL.similarity(len(origin & target), len(origin), len(target))
        if score:
            ranked.append((-score, path, title))
    return [dict(path=path, title=title) for _, path, title in sorted(ranked)[:3]]


def application(env, start_response):
    status, result = "404 Not Found", []
    if env["PATH_INFO"] == "/health" and env["REQUEST_METHOD"] == "GET":
        status, result = "200 OK", {"status": "ok"}
    elif env["PATH_INFO"] == "/related":
        if env["REQUEST_METHOD"] != "GET":
            status = "405 Method Not Allowed"
        else:
            params = parse_qs(env.get("QUERY_STRING", ""))
            items = related(params.get("page", [""])[0])
            if items is not None:
                status, result = "200 OK", items
    data = json.dumps(result, ensure_ascii=False).encode()
    headers = [
        ("Content-Type", "application/json; charset=utf-8"),
        ("Content-Length", str(len(data))),
    ]
    if status.startswith("405"):
        headers.append(("Allow", "GET"))
    start_response(status, headers)
    return [data]
