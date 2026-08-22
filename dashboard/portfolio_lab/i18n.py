from __future__ import annotations

import json
import string
from functools import lru_cache
from pathlib import Path
from typing import Any

SUPPORTED_LANGUAGES = ("en", "pt-BR")
DEFAULT_LANGUAGE = "en"
LOCALES_DIR = Path(__file__).resolve().parents[1] / "locales"


@lru_cache(maxsize=None)
def catalog(language: str) -> dict[str, str]:
    language = language if language in SUPPORTED_LANGUAGES else DEFAULT_LANGUAGE
    with (LOCALES_DIR / f"{language}.json").open(encoding="utf-8") as stream:
        values = json.load(stream)
    return values


def tr(language: str, key: str, **values: Any) -> str:
    text = catalog(language).get(key)
    if text is None:
        text = catalog(DEFAULT_LANGUAGE).get(key, key)
    return text.format(**values) if values else text


def validate_catalogs() -> list[str]:
    errors: list[str] = []
    catalogs = {language: catalog(language) for language in SUPPORTED_LANGUAGES}
    all_keys = set().union(*(values.keys() for values in catalogs.values()))
    for language, values in catalogs.items():
        missing = sorted(all_keys - values.keys())
        if missing:
            errors.append(f"{language}: missing keys: {', '.join(missing)}")
        empty = sorted(key for key, value in values.items() if not str(value).strip())
        if empty:
            errors.append(f"{language}: empty values: {', '.join(empty)}")
        placeholders = sorted(key for key, value in values.items() if "TODO" in value or "{{" in value)
        if placeholders:
            errors.append(f"{language}: unresolved placeholders: {', '.join(placeholders)}")
    english_fields = {
        key: {field for _, field, _, _ in string.Formatter().parse(value) if field}
        for key, value in catalogs[DEFAULT_LANGUAGE].items()
    }
    for language, values in catalogs.items():
        for key, expected in english_fields.items():
            if key not in values:
                continue
            actual = {field for _, field, _, _ in string.Formatter().parse(values[key]) if field}
            if actual != expected:
                errors.append(
                    f"{language}: placeholder mismatch for {key}: expected {sorted(expected)}, got {sorted(actual)}"
                )
    return errors


def format_percent(value: float | None, language: str, digits: int = 2) -> str:
    if value is None:
        return "—"
    try:
        number = float(value) * 100
    except (TypeError, ValueError):
        return "—"
    rendered = f"{number:,.{digits}f}%"
    if language == "pt-BR":
        rendered = rendered.replace(",", "#").replace(".", ",").replace("#", ".")
    return rendered


def format_number(value: float | None, language: str, digits: int = 2) -> str:
    if value is None:
        return "—"
    try:
        rendered = f"{float(value):,.{digits}f}"
    except (TypeError, ValueError):
        return "—"
    if language == "pt-BR":
        rendered = rendered.replace(",", "#").replace(".", ",").replace("#", ".")
    return rendered


def format_currency(value: float | None, language: str, digits: int = 2) -> str:
    rendered = format_number(value, language, digits)
    if rendered == "—":
        return rendered
    return f"R$ {rendered}" if language == "pt-BR" else f"BRL {rendered}"
