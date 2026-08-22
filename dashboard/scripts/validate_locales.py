from __future__ import annotations

import ast
from pathlib import Path

from portfolio_lab.i18n import validate_catalogs

VISIBLE_COMPONENTS = {"Button", "H1", "H2", "H3", "Label", "P", "Td", "Th"}


def visible_literal_errors() -> list[str]:
    path = Path(__file__).resolve().parents[1] / "app.py"
    tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
    errors: list[str] = []
    for node in ast.walk(tree):
        if not isinstance(node, ast.Call) or not isinstance(node.func, ast.Attribute):
            continue
        if node.func.attr not in VISIBLE_COMPONENTS:
            continue
        candidates = list(node.args)
        candidates.extend(keyword.value for keyword in node.keywords if keyword.arg == "children")
        for candidate in candidates:
            if isinstance(candidate, ast.Constant) and isinstance(candidate.value, str) and candidate.value.strip():
                errors.append(f"app.py:{candidate.lineno}: visible literal {candidate.value!r}; use tr(language, key)")
    return errors


def main() -> int:
    errors = validate_catalogs() + visible_literal_errors()
    if errors:
        print("\n".join(errors))
        return 1
    print("Locale catalogs are synchronized and valid.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
