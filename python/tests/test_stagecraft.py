"""Pedagogical stagecraft, native posters and constructive-model invariants."""

from contextlib import redirect_stdout
from io import StringIO
import json
import math
from pathlib import Path
import tempfile
from unittest import TestCase
from xml.etree import ElementTree as ET

from lyranim import ProblemStatement, TheoremStage, Scene, is_valid_tape, models, renderPosterSvg, render_poster_svg
from lyranim import geometry as g
from lyranim.cli import main


class StatementTest(TestCase):
    claim = dict(
        badge="LEMMA",
        title="A square",
        givens=[r"a,b\in\mathbb{R}"],
        definitions=[{"tex": "d=a-b"}],
        hypothesis={"text": "Choose a positive difference."},
        goal=r"d^2\ge 0",
        qedSeal={"at": 5},
        sourceSpan={"start": 1, "end": 2},
    )

    def test_stage_and_alias(self):
        self.assertEqual(TheoremStage(self.claim), ProblemStatement(**self.claim))
        s = Scene().problem_statement(self.claim)
        self.assertEqual(s.time, 5.5)
        tape = s.to_dict()
        self.assertTrue(is_valid_tape(tape))
        p = next(p for p in tape["blocks"][0]["items"] if p.get("value") == self.claim["goal"])
        self.assertEqual(p["sourceSpan"], self.claim["sourceSpan"])
        self.assertTrue(p["fixedInFrame"])
        self.assertEqual(p["effects"][0]["scale"], 0.64)
        self.assertIn("(460,44)", s.to_tikz())
        self.assertIn("(218,410)", s.to_tikz(0))
        self.assertNotIn("Q.E.D.", s.to_tikz(3.5))
        self.assertIn("Q.E.D.", s.render_poster_svg(time=5.5))
        self.assertEqual(s.to_poster_svg(), renderPosterSvg(tape))

    def test_invalid_stage(self):
        for patch in (
            {"badge": ""},
            {"givens": []},
            {"definitions": ["x", "y", "z"]},
            {"goal": {"tex": "a", "text": "b"}},
            {"goal": None},
            {"pin_at": -1},
            {"duration": math.nan},
            {"qed_seal": {"at": 3}},
            {"title": "a" * 37},
        ):
            with self.subTest(patch=patch), self.assertRaises(ValueError):
                TheoremStage(self.claim, **patch)
        scene = Scene().tex("x", name="x").move("x", (300, 115), scale=0.75)
        self.assertEqual(scene.to_dict()["blocks"][0]["items"][0]["effects"][-1]["scale"], 0.75)
        self.assertIn(r"\fontsize{27}", scene.to_tikz())


class PosterTest(TestCase):
    def test_cli_and_native(self):
        t = Scene("Two <terms> & π").tex("x^2=x x").wait(0.5).to_dict()
        poster = render_poster_svg(t, theme="warm-monograph")
        root = ET.fromstring(poster)
        self.assertEqual(root.attrib["data-issues"], "0")
        self.assertEqual(float(root.attrib["data-time"]), 1.5)
        self.assertIn("baseline-shift", poster)
        self.assertIn("&lt;terms&gt;", poster)
        self.assertNotIn("foreignObject", poster)
        self.assertNotIn("<text", render_poster_svg(t, time=0))
        self.assertIn('overflow="hidden"', render_poster_svg(t, time=0.5))
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "x.json"
            path.write_text(json.dumps(t), encoding="utf-8")
            with redirect_stdout(StringIO()) as output:
                self.assertEqual(main(["poster", str(path), "--theme", "warm-monograph"]), 0)
            self.assertEqual(output.getvalue().strip(), poster)
        for opts in ({"samples": 0}, {"samples": 121}, {"samples": True}, {"time": -1}, {"time": 2}, {"theme": "xxx"}):
            with self.assertRaises(ValueError):
                render_poster_svg(t, **opts)

    def test_clean_frame_beats_collision_and_markup_is_inert(self):
        s = (
            Scene()
            .text("</text><script/>", at=(120, 100))
            .tex(r"\frac{a}{b}", at=(450, 250))
            .wait(0.3)
            .line((370, 250), (550, 250))
        )
        poster = s.render_poster_svg()
        self.assertNotIn("<script", poster)
        self.assertEqual(ET.fromstring(poster).attrib["data-issues"], "0")
        self.assertGreater(int(ET.fromstring(s.render_poster_svg(time=s.time)).attrib["data-issues"]), 0)
        with self.assertRaises(ValueError):
            Scene().tex(r"\href{run:bad}{test}").render_poster_svg()


class ConstructionTest(TestCase):
    def test_centres_and_power(self):
        a, b, c = (0, 0), (4, 0), (0, 3)
        t = g.olympiad_triangle(a, b, c)
        self.assertEqual(t["O"], [2, 1.5])
        self.assertEqual(t["H"], [0, 0])
        self.assertEqual(t["K"], g.symmedian_point(a, b, c))
        self.assertAlmostEqual(t["K"][0], 0.72)
        self.assertAlmostEqual(t["K"][1], 0.96)
        self.assertEqual(g.euler_line(a, b, c), g.line(t["O"], t["H"]))
        with self.assertRaises(ValueError):
            g.euler_line((0, 0), (1, 0), (0.5, math.sqrt(3) / 2))
        disks = [g.circle(p, r) for p, r in zip([a, b, c], [1, 2, 3])]
        q = g.radical_center(*disks)
        for k in disks:
            self.assertAlmostEqual(g.power(q, k), g.power(q, disks[0]))
        markers = {n: t[n] for n in "OGHK"}
        boxes = list(g.olympiad_labels({n: [220 + 20 * x, 245 - 20 * y] for n, (x, y) in markers.items()}).values())
        for i, box in enumerate(boxes):
            self.assertFalse(any(g._overlap(list(box.values()), list(other.values())) for other in boxes[:i]))

    def test_inversion_and_constraints(self):
        k = g.circle([1, 0], 5)
        q = g.circle_inversion([4, 0], k)
        self.assertAlmostEqual(g._dist(k["center"], q) * 3, 25)
        self.assertAlmostEqual(g.circle_inversion(q, k)[0], 4)
        self.assertEqual(g.circle_inversion(g.circle([2, 0], 1), k)["kind"], "line")
        self.assertEqual(g.circle_inversion(g.line([2, 0], [2, 1]), k)["kind"], "circle")
        with self.assertRaises(ValueError):
            g.circle_inversion([1, 0], k)
        v = g.cyclic_polygon(k, [0, 1.5, 3, 4.5])
        self.assertEqual(g.drag_vertex(v, 0, v[2]), v)
        m = g.drag_vertex(v, 0, [-30, 20], "cyclic", k)
        self.assertAlmostEqual(g._dist(m[0], k["center"]), 5)
        self.assertGreater(g._dist(m[0], m[1]), 0.09)
        self.assertEqual(v[1:], m[1:])

    def test_all_models_seeking_and_export(self):
        choices = [
            models.olympiad(c, handle="A" if c in ("cyclic", "convex") else None)
            for c in ("euler", "symmedian", "inversion", "radical", "cyclic", "convex")
        ]
        choices.extend([models.inequality([(-1, 0, 1), (0, 0.2, 0.5), (2, 1, 3)]), models.lattice(12)])
        for spec in choices:
            with self.subTest(spec=spec):
                s = (
                    Scene()
                    .slider("u")
                    .model(spec, scale=80 if spec["type"] != "olympiad" else 154, duration=4, slider="u")
                )
                m = s.to_dict()["blocks"][0]["items"][0]["model"]
                start = models.constructive_frame(m, 0)
                end = models.constructive_frame(m, 4)
                self.assertNotEqual(start, end)
                self.assertEqual(start, models.constructive_frame(m, 4, params={"u": 0}))
                self.assertEqual(end, models.constructive_frame(m, 0, params={"u": 1}))
                self.assertNotIn("expanded by the browser", s.to_tikz())
                self.assertEqual(ET.fromstring(s.render_poster_svg()).attrib["data-issues"], "0")
        for f in (
            lambda: models.inequality([(1, 0, 2), (1, 3, 4)]),
            lambda: models.inequality([(1, 4, 3), (2, 3, 4)]),
            lambda: models.lattice(121),
            lambda: models.olympiad("euler", handle="A"),
        ):
            with self.assertRaises(ValueError):
                f()
