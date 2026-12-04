"""Проверка синтаксиса JS (esprima) и баланса скобок CSS.

Запуск: py -m tests.check_syntax   или   py tests/check_syntax.py
Код возврата 0 — синтаксис в порядке, 1 — есть ошибки.
"""
import pathlib
import sys

import esprima

ROOT = pathlib.Path(__file__).resolve().parents[1]

JS_FILES = [
    "js/app.js",
    "js/cloud.js",
    "js/data.js",
    "js/storage.js",
    "js/tracks.js",
    "tests/smoke.spec.js",
    "tests/friends.spec.js",
]

CSS_FILES = [
    "css/styles.css",
]


def check_js(rel: str) -> bool:
    path = ROOT / rel
    if not path.exists():
        print(f"SKIP  {rel}: файла нет")
        return True
    source = path.read_text(encoding="utf-8")
    try:
        esprima.parseScript(source, tolerant=False)
    except Exception as error:  # noqa: BLE001 - esprima кидает свой тип
        print(f"FAIL  {rel}: {error}")
        return False
    print(f"OK    {rel}: синтаксис в порядке")
    return True


def check_css(rel: str) -> bool:
    path = ROOT / rel
    if not path.exists():
        print(f"SKIP  {rel}: файла нет")
        return True
    source = path.read_text(encoding="utf-8")
    depth = 0
    for index, char in enumerate(source):
        if char == "{":
            depth += 1
        elif char == "}":
            depth -= 1
            if depth < 0:
                line = source.count("\n", 0, index) + 1
                print(f"FAIL  {rel}: лишняя скобка на строке {line}")
                return False
    if depth != 0:
        print(f"FAIL  {rel}: скобок не хватает (баланс {depth})")
        return False
    print(f"OK    {rel}: баланс скобок в порядке")
    return True


def main() -> int:
    ok = True
    for rel in JS_FILES:
        ok = check_js(rel) and ok
    for rel in CSS_FILES:
        ok = check_css(rel) and ok
    print("Итог:", "всё в порядке" if ok else "есть ошибки")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
