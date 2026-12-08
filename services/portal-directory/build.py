import json
import sqlite3
import subprocess
from pathlib import Path

root = Path(__file__).resolve().parent
subprocess.run(
    ["/usr/bin/c++", "-std=c++17", "-O2", "-shared", "-fPIC", "rank.cpp", "-o", "rank.so"],
    cwd=root,
    check=True,
)
with sqlite3.connect(root / "directory.sqlite") as db:
    db.execute(
        "CREATE TABLE IF NOT EXISTS portals(path TEXT PRIMARY KEY, title TEXT NOT NULL, tags TEXT NOT NULL)"
    )
    db.execute("DELETE FROM portals")
    db.executemany(
        "INSERT INTO portals VALUES (?, ?, ?)", json.loads((root / "catalog.json").read_text())
    )
