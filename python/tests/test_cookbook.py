"""Every ```python block in docs/cookbook runs, in order, in one namespace per guide.

Blocks fenced as ```py are illustrative (they need IPython or a downloaded
script) and are only compiled. The Quarto cell and the Marimo app run too.
"""

import contextlib
import io
import re
import sys
import types
from unittest import TestCase

from lyranim import Scene, validate_tape

from .helpers import ROOT

COOKBOOK = ROOT / "docs" / "cookbook"
GUIDES = sorted(p for p in COOKBOOK.glob("*.md") if p.name != "OVERNIGHT_PYPI_REPORT.md")


def blocks(text, lang):
    return re.findall(rf"^```{lang}\n(.*?)^```", text, re.S | re.M)


def run(code_blocks, label):
    namespace = {}
    with contextlib.redirect_stdout(io.StringIO()) as out:
        for i, src in enumerate(code_blocks):
            exec(compile(src, f"{label}[{i}]", "exec"), namespace)  # noqa: S102
    return namespace, out.getvalue()


class Guides(TestCase):
    def test_guides_exist(self):
        names = {p.stem for p in GUIDES}
        self.assertTrue({"README", "frontends", "olympiad-geometry", "analytic-number-theory", "lean-calc-chains", "dynamical-systems", "linear-algebra", "manim-migration"} <= names)

    def test_python_blocks_run_and_scenes_validate(self):
        ran = 0
        for path in GUIDES:
            code = blocks(path.read_text(encoding="utf-8"), "python")
            if not code:
                continue
            namespace, _ = run(code, path.name)
            ran += len(code)
            for value in namespace.values():
                if isinstance(value, Scene):
                    validate_tape(value.to_dict())
        self.assertGreaterEqual(ran, 15)

    def test_illustrative_blocks_compile(self):
        for path in GUIDES:
            for src in blocks(path.read_text(encoding="utf-8"), "py"):
                compile(src, path.name, "exec")

    def test_links_to_notebooks_resolve(self):
        for path in GUIDES:
            for target in re.findall(r"\]\((\.\./\.\./examples/notebooks/[^)]+)\)", path.read_text(encoding="utf-8")):
                self.assertTrue((path.parent / target).resolve().exists(), f"{path.name}: {target}")

    def test_local_links_resolve(self):
        for path in GUIDES:
            for target in re.findall(r"\]\(([\w.-]+\.(?:md|py|qmd))\)", path.read_text(encoding="utf-8")):
                self.assertTrue((path.parent / target).exists(), f"{path.name}: {target}")


class Frontends(TestCase):
    def test_quarto_cell_runs(self):
        cells = re.findall(r"^```\{python\}\n(.*?)^```", (COOKBOOK / "quarto-lesson.qmd").read_text(), re.S | re.M)
        namespace, _ = run(cells, "quarto")
        validate_tape(namespace["lesson"].to_dict())

    def test_marimo_app_cells_run(self):
        cells = []

        class App:
            def cell(self, fn):
                cells.append(fn)
                return fn

            def run(self):
                pass

        stub = types.ModuleType("marimo")
        stub.App = App
        saved = sys.modules.get("marimo")
        sys.modules["marimo"] = stub
        try:
            namespace = {"__name__": "marimo_lesson"}
            exec(compile((COOKBOOK / "marimo_lesson.py").read_text(), "marimo_lesson.py", "exec"), namespace)  # noqa: S102
        finally:
            if saved is None:
                sys.modules.pop("marimo", None)
            else:
                sys.modules["marimo"] = saved
        Scene_, models = cells[0]()
        (scene,) = cells[1](Scene_, models)
        mime, html = scene._mime_()
        self.assertEqual(mime, "text/html")
        validate_tape(scene.to_dict())
