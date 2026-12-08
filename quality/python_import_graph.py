"""Report eager imports and circular dependencies in the local Django packages."""

from __future__ import annotations

import argparse
import ast
import json
from pathlib import Path


def module_paths(root: Path) -> dict[str, Path]:
    modules = {}
    for package in ("native", "booking"):
        for path in sorted((root / package).rglob("*.py")):
            parts = path.relative_to(root).with_suffix("").parts
            if "migrations" in parts or path.stem.startswith("test_") or path.stem == "tests":
                continue
            name = ".".join(parts[:-1] if path.stem == "__init__" else parts)
            modules[name] = path
    if not modules:
        raise ValueError(f"No Django source modules found in {root}")
    return modules


def eager_imports(tree: ast.AST):
    """Walk module/class initialization; skip lazy and type-check-only imports."""
    if isinstance(tree, (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda)):
        return
    if isinstance(tree, ast.If):
        test = tree.test
        if (isinstance(test, ast.Name) and test.id == "TYPE_CHECKING") or (
            isinstance(test, ast.Attribute)
            and isinstance(test.value, ast.Name)
            and test.value.id == "typing"
            and test.attr == "TYPE_CHECKING"
        ):
            for child in tree.orelse:
                yield from eager_imports(child)
            return
    if isinstance(tree, (ast.Import, ast.ImportFrom)):
        yield tree
    for child in ast.iter_child_nodes(tree):
        yield from eager_imports(child)


def graph(root: Path) -> dict[str, set[str]]:
    modules = module_paths(root)
    edges: dict[str, set[str]] = {name: set() for name in modules}
    for name, path in modules.items():
        package = name.split(".") if path.stem == "__init__" else name.split(".")[:-1]
        for node in eager_imports(ast.parse(path.read_text(encoding="utf-8"), filename=str(path))):
            targets = []
            if isinstance(node, ast.Import):
                targets = [alias.name for alias in node.names]
            else:
                if node.level:
                    if node.level > len(package):
                        raise ValueError(f"Invalid relative import at {path}:{node.lineno}")
                    prefix = package[:len(package) - node.level + 1]
                    base = ".".join(prefix + ([node.module] if node.module else []))
                else:
                    base = node.module or ""
                targets = [
                    f"{base}.{alias.name}" if f"{base}.{alias.name}" in modules else base
                    for alias in node.names
                ]
            for target in targets:
                parts = target.split(".")
                for end in range(len(parts), 0, -1):
                    resolved = ".".join(parts[:end])
                    if resolved in modules:
                        if resolved != name:
                            edges[name].add(resolved)
                        break
    return edges


def cyclic_edges(edges: dict[str, set[str]]) -> list[tuple[str, str]]:
    """An edge belongs to a cycle exactly when its destination can reach its source."""
    result = []
    for source, destinations in sorted(edges.items()):
        for destination in sorted(destinations):
            pending = [destination]
            seen = set()
            while pending:
                current = pending.pop()
                if current == source:
                    result.append((source, destination))
                    break
                if current not in seen:
                    seen.add(current)
                    pending.extend(edges.get(current, set()) - seen)
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--baseline", type=Path, help="Previous source tree; reject new cyclic edges")
    parser.add_argument("--fail-on-cycle", action="store_true")
    args = parser.parse_args()
    edges = graph(args.root)
    cycles = cyclic_edges(edges)
    previous = set(cyclic_edges(graph(args.baseline))) if args.baseline else set()
    added = sorted(set(cycles) - previous)
    print(json.dumps({"modules": len(edges), "edges": sum(map(len, edges.values())),
                      "cyclic_edges": cycles, "new_cyclic_edges": added}, indent=2))
    return int(bool((args.fail_on_cycle and cycles) or (args.baseline and added)))


if __name__ == "__main__":
    raise SystemExit(main())
