#!/usr/bin/env python3
"""Require documentation on every packaged Python module, class, and function."""

from __future__ import annotations

import ast
from pathlib import Path


def undocumented_symbols(source: Path) -> list[str]:
    """Return qualified locations of definitions that have no docstring."""

    tree = ast.parse(source.read_text(encoding="utf-8"), filename=str(source))
    failures: list[str] = []
    if ast.get_docstring(tree, clean=False) is None:
        failures.append(f"{source}:1 module")
    parents: list[str] = []

    class Visitor(ast.NodeVisitor):
        """Track nested definitions while preserving qualified names."""

        def _visit_definition(self, node: ast.ClassDef | ast.FunctionDef | ast.AsyncFunctionDef) -> None:
            qualified = ".".join((*parents, node.name))
            if ast.get_docstring(node, clean=False) is None:
                failures.append(f"{source}:{node.lineno} {qualified}")
            parents.append(node.name)
            self.generic_visit(node)
            parents.pop()

        def visit_ClassDef(self, node: ast.ClassDef) -> None:  # noqa: N802 - ast visitor protocol
            """Inspect a class and its nested definitions."""

            self._visit_definition(node)

        def visit_FunctionDef(self, node: ast.FunctionDef) -> None:  # noqa: N802 - ast visitor protocol
            """Inspect a synchronous function or method."""

            self._visit_definition(node)

        def visit_AsyncFunctionDef(self, node: ast.AsyncFunctionDef) -> None:  # noqa: N802 - ast visitor protocol
            """Inspect an asynchronous function or method."""

            self._visit_definition(node)

    Visitor().visit(tree)
    return failures


def main() -> None:
    """Audit every Python source shipped in the computation engine package."""

    project = Path(__file__).resolve().parents[1]
    package = project / "engine" / "omnplanning_engine"
    failures = [failure for source in sorted(package.rglob("*.py")) for failure in undocumented_symbols(source)]
    if failures:
        raise SystemExit("Python docstring check failed:\n- " + "\n- ".join(failures))
    print(f"Python docstring check passed for {len(tuple(package.rglob('*.py')))} packaged modules.")


if __name__ == "__main__":
    main()
