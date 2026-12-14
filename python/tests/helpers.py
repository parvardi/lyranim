"""Shared test utilities. No third-party packages: the suite runs under unittest."""

from __future__ import annotations

import copy
import json
import math
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = Path(__file__).resolve().parent / "fixtures"


class _Frame(HTMLParser):
    def __init__(self):
        super().__init__()
        self.attrs = None

    def handle_starttag(self, tag, attrs):
        if tag == "iframe" and self.attrs is None:
            self.attrs = dict(attrs)


def iframe(html: str) -> dict:
    p = _Frame()
    p.feed(html)
    assert p.attrs is not None, "no iframe in output"
    return p.attrs


def embedded_tape(document: str) -> dict:
    """The JSON tape inside a ``<lyranim-player>`` script element."""
    data = document.split('type="application/json">', 1)[1].split("</script>", 1)[0]
    return json.loads(data)


def items(scene, block=-1):
    return scene.to_dict()["blocks"][block]["items"]


def program(body: str, name: str = "Demo", header: str = "from manim import *\n") -> str:
    return header + f"class {name}(Scene):\n    def construct(self):\n" + "".join(
        f"        {line}\n" for line in body.splitlines()
    )


def apply_patch(base: dict, patch) -> dict:
    out = copy.deepcopy(base)
    for pointer, value in patch:
        keys = pointer.split("/")[1:]
        target = out
        for k in keys[:-1]:
            target = target[int(k)] if isinstance(target, list) else target[k]
        last = keys[-1]
        if isinstance(target, list):
            target[int(last)] = value
        elif value == "__delete__":
            target.pop(last, None)
        else:
            target[last] = value
    return out


def assert_close(test, a, b, path="$", rel=1e-12, abs_tol=1e-9):
    if isinstance(a, dict):
        test.assertEqual(set(a), set(b), path)
        for k in a:
            assert_close(test, a[k], b[k], f"{path}.{k}", rel, abs_tol)
    elif isinstance(a, list):
        test.assertEqual(len(a), len(b), path)
        for i, (x, y) in enumerate(zip(a, b)):
            assert_close(test, x, y, f"{path}[{i}]", rel, abs_tol)
    elif isinstance(a, (int, float)) and isinstance(b, (int, float)) and not isinstance(a, bool):
        test.assertTrue(math.isclose(a, b, rel_tol=rel, abs_tol=abs_tol), f"{path}: {a} != {b}")
    else:
        test.assertEqual(a, b, path)


def drop_none(x):
    if isinstance(x, dict):
        return {k: drop_none(v) for k, v in x.items() if v is not None and k != "highlight"}
    if isinstance(x, list):
        return [drop_none(v) for v in x]
    return x
