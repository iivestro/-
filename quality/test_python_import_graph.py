import tempfile
import unittest
from pathlib import Path

from python_import_graph import cyclic_edges, graph


class ImportGraphTests(unittest.TestCase):
    def test_relative_absolute_cycles_and_lazy_imports(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            sources = {
                "native/__init__.py": "",
                "native/a.py": "from . import b\n",
                "native/b.py": "from native.a import value\n",
                "native/c.py": "from typing import TYPE_CHECKING\nif TYPE_CHECKING:\n    from native import a\ndef deferred():\n    from native import b\n",
                "native/test_ignored.py": "from native import b\n",
                "booking/__init__.py": "",
                "booking/views.py": "import native.a\n",
            }
            for filename, content in sources.items():
                path = root / filename
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(content, encoding="utf-8")
            edges = graph(root)
            self.assertEqual(cyclic_edges(edges), [("native.a", "native.b"), ("native.b", "native.a")])
            self.assertEqual(edges["native.c"], set())
            self.assertNotIn("native.test_ignored", edges)

    def test_acyclic_graph(self):
        self.assertEqual(cyclic_edges({"a": {"b"}, "b": {"c"}, "c": set()}), [])

    def test_empty_source_is_not_a_success(self):
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaises(ValueError):
                graph(Path(directory))


if __name__ == "__main__":
    unittest.main()
