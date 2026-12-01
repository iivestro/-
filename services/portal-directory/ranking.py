"""Public portal directory. The catalog contains only public navigation metadata."""
import ctypes
import sqlite3
from pathlib import Path
from contextlib import closing

ROOT = Path(__file__).resolve().parent
MODEL = ctypes.CDLL(str(ROOT / "rank.so"))
MODEL.similarity.argtypes = [ctypes.c_int] * 3
MODEL.similarity.restype = ctypes.c_double
DB = (ROOT / "directory.sqlite").as_uri() + "?mode=ro&immutable=1"


def related(page):
    with closing(sqlite3.connect(DB, uri=True)) as db:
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
