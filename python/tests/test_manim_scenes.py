"""New 2D Manim families. Imported scenes are always inert strings."""

import math
import tempfile
from copy import deepcopy
from pathlib import Path
from unittest import TestCase

from lyranim import (
    BarChart,
    BraceBetweenPoints,
    Code,
    DecimalNumber,
    Difference,
    Exclusion,
    Intersection,
    LinearTransformationScene,
    MovingCameraScene,
    TapeError,
    Union,
    ValueTracker,
    ZoomedScene,
    add_updater,
    always_redraw,
    from_manim,
    render_poster_svg,
    validate_tape,
)
from lyranim.export import _state, _loupe
from lyranim.manim import translate


def program(body, base="Scene"):
    return (
        "from manim import *\nclass Demo("
        + base
        + "):\n def construct(self):\n  "
        + body.replace("\n", "\n  ")
    )


def read(body, base="Scene"):
    return from_manim(program(body, base)).validate().to_dict()["blocks"][0]


def area(p):
    v = p["points"]
    return (
        math.fsum(x * v[(i + 1) % len(v)][1] - y * v[(i + 1) % len(v)][0] for i, (x, y) in enumerate(v)) / 2
    )


class SceneFamilies(TestCase):
    def test_camera_and_restore(self):
        with self.assertRaises(ValueError):
            MovingCameraScene().restore()
        s = MovingCameraScene().save_state().focus([230, 160], 2).restore(0.5)
        self.assertEqual(s.validate().time, 1.5)
        self.assertEqual(s.to_dict()["blocks"][0]["focus"][-1]["center"], [480, 270])
        block = read(
            "f=self.camera.frame\nself.add(Dot())\nf.save_state()\nself.play(f.animate.shift(RIGHT).scale(0.5))\nself.play(Restore(f))",
            "MovingCameraScene",
        )
        self.assertEqual([p["zoom"] for p in block["focus"]], [2, 1])

    def test_zoom_track_is_independent(self):
        b = read(
            "self.add(Dot())\nf=self.zoomed_camera.frame\nf.move_to(LEFT)\nf.save_state()\nself.zoomed_display.move_to(3*RIGHT)\nself.activate_zooming()\nself.play(f.animate.shift(RIGHT).scale(.5))\nself.play(Restore(f))",
            "ZoomedScene",
        )
        self.assertNotIn("focus", b)
        lens = b["loupe"]
        self.assertEqual(lens["center"], [412.5, 270])
        self.assertEqual(lens["at"], [682.5, 270])
        self.assertEqual([p["zoom"] for p in lens["track"]], [6, 3])
        s = (
            ZoomedScene()
            .add(
                dict(kind="path", points=[[200, 270], [720, 270]], width=2),
                dict(kind="dot", at=[507, 270], radius=8, color="coral"),
            )
            .wait(0.5)
        )
        s.activate_zooming(at=(750, 220), radius=90, zoom=3).zoom_to((482, 270), 3)
        tape = s.validate().to_dict()
        block = tape["blocks"][0]
        self.assertEqual(_loupe(block["loupe"], 0, block["items"]), [])
        inset = _loupe(block["loupe"], 0.5, block["items"])
        clipped = next(p for p in inset if p.get("fill") == "coral")
        self.assertGreater(len(clipped["points"]), 3)
        self.assertLessEqual(max(math.dist([750, 220], p) for p in clipped["points"]), 90 + 1e-8)
        self.assertIn("840,220", s.to_tikz(0.9))
        self.assertIn("840 220", render_poster_svg(tape, time=0.9))
        for key, bad in [("zoom", 0), ("at", []), ("track", [{}]), ("start", -1), ("radius", 481)]:
            trial = deepcopy(tape)
            trial["blocks"][0]["loupe"][key] = bad
            with self.assertRaises(TapeError):
                validate_tape(trial)

    def test_matrix_preserves_vertices(self):
        s = LinearTransformationScene().add(
            dict(kind="path", points=[[480, 270], [530, 220]]), dict(kind="dot", at=[530, 220])
        )
        s.apply_matrix([[-1, 0], [0, 1]], 2).apply_matrix([[1, 1], [0, 1]], 1)
        item, dot = s.validate().to_dict()["blocks"][0]["items"]
        self.assertEqual(_state(item, 1)["geometry"][0]["points"][1], [480, 220])
        self.assertEqual(_state(item, 3)["geometry"][0]["points"][1], [480, 220])
        self.assertEqual(_state(dot, 3)["offset"], [-50, 0])
        self.assertIn("480,220", s.to_tikz(1).replace(" ", ""))
        self.assertIn("480 220", render_poster_svg(s.to_dict(), time=1))
        shape = dict(
            kind="path",
            points=[[450, 300], [500, 300]],
            effects=[
                dict(
                    kind="morph",
                    start=0,
                    duration=1,
                    to=[dict(closed=True, points=[[450, 300], [500, 300], [480, 240]])],
                )
            ],
        )
        changed = LinearTransformationScene().add(shape).apply_matrix([[-1, 0], [0, 1]])
        line = changed.validate().to_dict()["blocks"][0]["items"][0]
        tri = _state(line, 1.5)["geometry"][0]
        self.assertTrue(tri["closed"])
        self.assertEqual(tri["points"], [[480, 300], [480, 300], [480, 240]])
        bad = s.to_dict()
        bad["blocks"][0]["items"][0]["effects"][0]["to"][0]["points"].pop()
        with self.assertRaises(TapeError):
            validate_tape(bad)
        b = read(
            "self.add_vector([1,1],animate=False)\nself.apply_matrix([[1,1],[0,1]])\nself.apply_matrix([[-1,0],[0,1]])",
            "LinearTransformationScene",
        )
        effects = b["items"][0]["effects"][-2:]
        self.assertTrue(all(e["pointwise"] for e in effects))
        self.assertEqual([e["to"][0]["points"][-1] for e in effects], [[615, 202.5], [345, 202.5]])


class SampledObjects(TestCase):
    def test_detached_frames_and_rounding(self):
        t = ValueTracker(-1)
        d = dict(kind="dot", at=[30, 60])

        def move(copy, x):
            copy["at"][0] += x

        a = add_updater(d, t, 1, move, steps=2)
        self.assertEqual([f[0]["at"][0] for f in a["frames"]], [29, 30, 31])
        self.assertEqual(t.get_value(), 1)
        self.assertEqual(d["at"], [30, 60])
        t.increment_value(1)
        b = always_redraw(t, 3, lambda v: DecimalNumber(v, places=0), steps=2)
        self.assertEqual([f[0]["value"] for f in b["frames"]], ["2", "3", "3"])
        self.assertEqual(DecimalNumber(-2.5, places=0)["value"], "-3")
        self.assertEqual(DecimalNumber(1.005)["value"], "1.00")
        s = MovingCameraScene().wait(1).play(a, b)
        self.assertEqual(s.validate().time, 3)
        self.assertEqual(s.to_dict()["blocks"][0]["items"][0]["timing"]["start"], 1)

    def test_read_only_dependencies_and_late_attachment(self):
        b = read(
            "v=ValueTracker(0)\nd=DecimalNumber(0)\nself.add(d)\nself.wait(1)\nd.add_updater(lambda x:x.set_value(v.get_value()))\nself.play(v.animate.set_value(4),rate_func=linear)\nd.clear_updaters()\nself.play(v.animate.increment_value(1))"
        )
        old, track = b["items"]
        self.assertEqual(old["effects"][-1], dict(kind="fade", start=1, duration=0))
        self.assertEqual([f[0]["value"] for f in track["frames"][::12]], ["0.00", "2.00", "4.00"])
        self.assertEqual(track["timing"]["start"], 1)
        self.assertEqual(track["timing"]["duration"], 1)

    def test_chained_updates_and_decimal_motion(self):
        b = read(
            "t=ValueTracker(1)\nd=DecimalNumber(1).add_updater(lambda x:x.set_value(t.get_value()).move_to(t.get_value()*RIGHT))\nl=Line().add_updater(lambda x:x.become(Line(ORIGIN,UP*t.get_value())))\nself.add(d,l)\nself.play(t.animate.increment_value(1))"
        )
        value, line = [p["frames"][-1][0] for p in b["items"]]
        self.assertEqual((value["value"], value["at"]), ("2.00", [615, 270]))
        self.assertEqual(line["points"][-1], [480, 135])
        b = read(
            "d=DecimalNumber(2)\nself.add(d)\nself.play(d.animate.set_value(8))\nself.play(ChangeDecimalToValue(d,4))"
        )
        self.assertEqual([f[0]["value"] for f in b["items"][0]["frames"][::24]], ["2.00", "8.00", "4.00"])

    def test_destructive_callbacks_and_source_paths_are_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            sentinel = Path(temp) / "sentinel"
            for body in [
                "d.add_updater(lambda m,dt:m.shift(dt*UP))",
                "d.add_updater(lambda m:m.shift(RIGHT))",
                "d.add_updater(lambda m:v.set_value(4))",
                "d.add_updater(lambda m:m.move_to(v.set_value(4)*RIGHT))",
                "always_redraw(lambda:self.add(Dot()))",
                "always_redraw(lambda:d.set_color(RED))",
                "always_redraw(lambda:self.camera.frame.scale(2))",
                f"self.add(Code(code_file={str(sentinel)!r}))",
                f"d.add_updater(lambda m:m.become(open({str(sentinel)!r},'w')))",
            ]:
                with self.subTest(body=body):
                    out = translate(program("d=Dot()\nv=ValueTracker(1)\n" + body))
                    self.assertTrue(out.errors)
                    self.assertFalse(sentinel.exists())


class VectorObjects(TestCase):
    def test_regions_and_holes(self):
        a = [[0, 0], [4, 0], [4, 4], [0, 4]]
        b = [[2, 0], [6, 0], [6, 4], [2, 4]]
        for op, expected in [(Union, 24), (Difference, 8), (Intersection, 8), (Exclusion, 16)]:
            self.assertEqual(sum(map(area, op(a, b[::-1]))), expected)
            block = read(f"self.add({op.__name__}(Circle(),Circle().shift(RIGHT),fill_opacity=.4))")
            self.assertTrue(all(p["closed"] for p in block["items"]))
        hole = Difference(a, [[1, 1], [3, 1], [3, 3], [1, 3]], fill="cyan")
        self.assertEqual([area(p) for p in hole], [12, 16, -4])
        self.assertEqual(hole[0]["width"], 0)
        self.assertTrue(all("fill" not in p for p in hole[1:]))
        self.assertIn("\\fill[", MovingCameraScene().add(hole).to_tikz())
        self.assertEqual(Intersection(a, [[4, 4], [5, 4], [4, 5]]), [])
        with self.assertRaises(ValueError):
            Union([[0, 0], [2, 0]], a)

    def test_bars_code_braces(self):
        self.assertEqual(BraceBetweenPoints([0, 0], [0, 100], direction=[1, 0])["points"][3], [24, 50])
        bars = BarChart([-1, 2, 0], names=["x", "y", "z"])
        self.assertEqual(len(bars), 6)
        self.assertGreater(bars[1]["points"][1][1], bars[0]["points"][0][1])
        self.assertLess(bars[3]["points"][1][1], bars[0]["points"][0][1])
        code = Code("x = 0\n    return x", focus=[dict(line=2, start=0.5, duration=1)])
        self.assertGreater(code[1]["at"][0], code[0]["at"][0])
        self.assertEqual(code[1]["effects"][0]["kind"], "indicate")
        tape = MovingCameraScene().add(code).validate().to_dict()
        self.assertIn('fill="#ffca73"', render_poster_svg(tape, time=1))
        self.assertNotIn('fill="#ffca73"', render_poster_svg(tape, time=0))
        b = read(
            "c=Code(code_string='x = 0\\nprint(x)',language='python')\nself.add(c)\nself.play(Indicate(c.code_lines[1]))"
        )
        self.assertEqual(b["items"][1]["effects"][-1]["kind"], "indicate")
        self.assertEqual(b["items"][0]["family"], "mono")
        b = read("self.add(BraceBetweenPoints(LEFT,RIGHT),BarChart([1,2],bar_names=['a','b']))")
        self.assertEqual(len(b["items"]), 6)
