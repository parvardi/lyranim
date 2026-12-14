"""Every showcase notebook is executed, error-free, current, and carries valid widget payloads.

The notebooks in ``examples/notebooks`` are generated and executed by
``examples/notebooks/build_notebooks.py``. These tests read the stored
outputs (no kernel needed) and re-run each notebook's code in-process to make
sure the stored tape is what the code produces today.
"""

import contextlib
import io
import json
import math
import os
import sys
from pathlib import Path
from unittest import TestCase

import lyranim
from lyranim import Scene, validate_tape

from .helpers import ROOT, embedded_tape, iframe

BOOKS = ROOT / "examples" / "notebooks"
NOTEBOOKS = sorted(BOOKS.glob("*.ipynb"))
TAPE = "application/vnd.lyranim.tape.v1+json"


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def outputs(nb):
    for cell in nb["cells"]:
        if cell["cell_type"] == "code":
            yield from cell["outputs"]


def first_difference(a, b, path="$"):
    if type(a) is not type(b):
        return f"{path}: {type(a).__name__} != {type(b).__name__}"
    if isinstance(a, dict):
        for k in sorted(set(a) | set(b), key=str):
            if a.get(k) != b.get(k):
                return first_difference(a.get(k), b.get(k), f"{path}.{k}")
    if isinstance(a, list):
        if len(a) != len(b):
            return f"{path}: length {len(a)} != {len(b)}"
        for i, (x, y) in enumerate(zip(a, b)):
            if x != y:
                return first_difference(x, y, f"{path}[{i}]")
    return f"{path}: {a!r:.60} != {b!r:.60}"


def source(cell):
    return "".join(cell["source"]) if isinstance(cell["source"], list) else cell["source"]


class Inventory(TestCase):
    def test_twenty_notebooks(self):
        self.assertEqual(len(NOTEBOOKS), 20)

    def test_topics_covered(self):
        names = " ".join(p.stem for p in NOTEBOOKS)
        for topic in ("nine-point", "dirichlet", "perron", "lean", "lorenz", "eigen", "manim", "spheres"):
            self.assertIn(topic, names)

    def test_nbformat_4(self):
        for path in NOTEBOOKS:
            nb = load(path)
            self.assertEqual((nb["nbformat"], nb["metadata"]["kernelspec"]["name"]), (4, "python3"), path.name)
            self.assertEqual(len({c["id"] for c in nb["cells"]}), len(nb["cells"]), path.name)


class Executed(TestCase):
    def test_every_code_cell_ran_in_order(self):
        for path in NOTEBOOKS:
            counts = [c["execution_count"] for c in load(path)["cells"] if c["cell_type"] == "code"]
            self.assertEqual(counts, list(range(1, len(counts) + 1)), path.name)

    def test_no_errors_or_stderr(self):
        for path in NOTEBOOKS:
            for out in outputs(load(path)):
                self.assertNotEqual(out["output_type"], "error", path.name)
                self.assertNotEqual(out.get("name"), "stderr", path.name)

    def test_setup_cell_reports_version(self):
        for path in NOTEBOOKS:
            first = next(outputs(load(path)))
            self.assertEqual("".join(first["text"]).strip(), "lyranim " + lyranim.__version__, path.name)


class Payloads(TestCase):
    def displays(self, path):
        return [o for o in outputs(load(path)) if o["output_type"] in ("execute_result", "display_data") and "text/html" in o["data"]]

    def test_each_notebook_displays_a_scene(self):
        for path in NOTEBOOKS:
            self.assertEqual(len(self.displays(path)), 1, path.name)

    def test_iframe_is_sandboxed_without_same_origin(self):
        for path in NOTEBOOKS:
            frame = iframe("".join(self.displays(path)[0]["data"]["text/html"]))
            self.assertEqual(frame["sandbox"], "allow-scripts allow-downloads", path.name)
            self.assertNotIn("allow-same-origin", frame["sandbox"])

    def test_html_payload_is_a_valid_tape(self):
        for path in NOTEBOOKS:
            srcdoc = iframe("".join(self.displays(path)[0]["data"]["text/html"]))["srcdoc"]
            validate_tape(embedded_tape(srcdoc))

    def test_json_payload_matches_html(self):
        for path in NOTEBOOKS:
            data = self.displays(path)[0]["data"]
            srcdoc = iframe("".join(data["text/html"]))["srcdoc"]
            self.assertEqual(validate_tape(data[TAPE]), embedded_tape(srcdoc), path.name)

    def test_no_script_breakout_in_srcdoc(self):
        for path in NOTEBOOKS:
            srcdoc = iframe("".join(self.displays(path)[0]["data"]["text/html"]))["srcdoc"]
            payload = srcdoc.split('type="application/json">', 1)[1].split("</script>", 1)[0]
            self.assertNotIn("<", payload, path.name)

    def test_autoloader_is_https(self):
        for path in NOTEBOOKS:
            srcdoc = iframe("".join(self.displays(path)[0]["data"]["text/html"]))["srcdoc"]
            self.assertIn('src="https://parvardi.github.io/lyranim/lyranim-autoload.global.js"', srcdoc)


# Stored tapes are built on one machine and checked on others (macOS arm64,
# Linux x86_64). Pure ``+ - * / sqrt`` numerics are bit-identical everywhere,
# but ``math.sin``/``cos``/``exp`` come from the platform libm, which may differ
# in the last bit. Allow that and nothing more: 1e-9 relative is a nanopixel on
# a 960 px stage. Chaotic numerics (Lorenz via ``science.rk45``) must avoid libm
# entirely so that they stay bit-identical; a tolerance cannot contain drift
# that grows exponentially along an orbit.
_REL, _ABS = 1e-9, 1e-9


def _tape_diff(a, b, path="$"):
    if type(a) is not type(b):
        return f"{path}: {a!r} != {b!r}"
    if isinstance(a, float):
        if a == b or (math.isfinite(a) and math.isfinite(b) and math.isclose(a, b, rel_tol=_REL, abs_tol=_ABS)):
            return None
        return f"{path}: {a!r} != {b!r}"
    if isinstance(a, dict):
        if a.keys() != b.keys():
            return f"{path}: keys {sorted(a.keys())} != {sorted(b.keys())}"
        for k in a:
            d = _tape_diff(a[k], b[k], f"{path}.{k}")
            if d is not None:
                return d
        return None
    if isinstance(a, list):
        if len(a) != len(b):
            return f"{path}: len {len(a)} != {len(b)}"
        for i, (x, y) in enumerate(zip(a, b)):
            d = _tape_diff(x, y, f"{path}[{i}]")
            if d is not None:
                return d
        return None
    return None if a == b else f"{path}: {a!r} != {b!r}"


class Reproducible(TestCase):
    """Re-run each notebook's own code (repository examples, not user input)."""

    def test_stored_tapes_are_current(self):
        sys.path.insert(0, str(BOOKS))
        old = os.getcwd()
        os.chdir(BOOKS)
        try:
            for path in NOTEBOOKS:  # check every notebook, so one run reports all stale tapes
                with self.subTest(notebook=path.name):
                    namespace = {}
                    with contextlib.redirect_stdout(io.StringIO()):
                        for cell in load(path)["cells"]:
                            if cell["cell_type"] == "code":
                                exec(compile(source(cell), str(path), "exec"), namespace)  # noqa: S102
                    scene = namespace["scene"]
                    self.assertIsInstance(scene, Scene)
                    stored = [o for o in outputs(load(path)) if TAPE in o.get("data", {})][0]["data"][TAPE]
                    fresh = scene.to_dict()
                    if fresh != stored:  # report one path; a full diff of large tapes is quadratic
                        diff = _tape_diff(fresh, stored)
                        if diff is not None:
                            self.fail(f"{path.name} is stale at {diff}: run build_notebooks.py")
        finally:
            os.chdir(old)
            sys.path.remove(str(BOOKS))

    def test_builder_lists_every_notebook(self):
        sys.path.insert(0, str(BOOKS))
        try:
            import build_notebooks
        finally:
            sys.path.remove(str(BOOKS))
        self.assertEqual(sorted(f"{slug}.ipynb" for slug, _, _ in build_notebooks.NOTEBOOKS), [p.name for p in NOTEBOOKS])

    def test_tape_diff_tolerates_only_sub_nanopixel_libm_drift(self):
        self.assertIsNone(_tape_diff({"p": [[10.0, 400.57669198066253]]}, {"p": [[10.0, 400.5766919806626]]}))
        self.assertIsNotNone(_tape_diff({"p": [[10.0, 312.7662990626882]]}, {"p": [[10.0, 312.76629944704194]]}))
        self.assertIsNotNone(_tape_diff({"p": [[10.0, 400.57669]]}, {"p": [[10.0, 400.57671]]}))
        self.assertIsNotNone(_tape_diff({"ok": True}, {"ok": 1}))
