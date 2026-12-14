"""Independent checks for the builder, Jupyter transport and literal scene reader."""

from html.parser import HTMLParser
import json
import math
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase

from lyranim import Scene, from_manim


class Frame(HTMLParser):
    def handle_starttag(self, tag, attrs):
        if tag == "iframe":
            self.attrs = dict(attrs)


def frame(html):
    parser = Frame()
    parser.feed(html)
    return parser.attrs


def items(scene):
    return scene.to_dict()["blocks"][-1]["items"]


def program(body, name="Demo"):
    return f"class {name}(Scene):\n    def construct(self):\n" + "".join(
        f"        {line}\n" for line in body.splitlines()
    )


class Builder(TestCase):
    def test_initial_frame(self):
        self.assertEqual(
            Scene().to_dict()["blocks"],
            [{"id": "main", "start": 0, "height": 540, "items": []}],
        )

    def test_unicode_json(self):
        scene = Scene("π", theme="warm-monograph").text("Γ", size=39)
        self.assertIn("π", scene.to_json())
        self.assertEqual(Scene.from_tape(scene.to_json()).to_dict(), scene.to_dict())

    def test_detached_values(self):
        metadata = {"lean": [1]}
        scene = Scene(metadata=metadata).tex("x")
        metadata["lean"].clear()
        other = scene.to_dict()
        other["blocks"].clear()
        self.assertEqual(scene.to_dict()["metadata"], {"lean": [1]})
        self.assertEqual(items(scene)[0]["value"], "x")

    def test_wait_advances_start(self):
        s = Scene().wait(0.25).text("Hello", duration=0)
        self.assertEqual(
            items(s)[0]["effects"], [dict(kind="write", start=0.25, duration=0)]
        )

    def test_block_bounds(self):
        s = (
            Scene()
            .block("one")
            .dot((30, 40), duration=2)
            .block("two", "Proof", height=650)
            .tex("x")
        )
        self.assertEqual([b["id"] for b in s.to_dict()["blocks"]], ["one", "two"])
        self.assertEqual(s.to_dict()["blocks"][1]["start"], 2)
        self.assertEqual(s.time, 3)

    def test_local_ids(self):
        s = Scene().tex("x", name="eq").block("second")
        with self.assertRaises(ValueError):
            s.fade("eq")
        s.tex("y", name="eq").match("eq", "z")
        self.assertEqual(items(s)[0]["effects"][-1]["tex"], "z")

    def test_cue_location(self):
        s = Scene().cue("first").wait(1.2).cue("second").wait(0.5)
        self.assertEqual(
            s.to_dict()["timeline"],
            [dict(id="first", time=0), dict(id="second", time=1.2)],
        )

    def test_move_and_fade(self):
        s = (
            Scene()
            .dot([120, 260], name="a", draggable=True)
            .move("a", (124, 219), path_arc=-0.55)
            .fade("a")
        )
        _, move, fade = items(s)[0]["effects"]
        self.assertEqual(move["to"], [124, 219])
        self.assertEqual(move["pathArc"], -0.55)
        self.assertEqual(fade["start"], 1.35)

    def test_circle_samples(self):
        circle = items(Scene().circle((320, 250), 72, steps=36))[0]
        self.assertTrue(circle["closed"])
        self.assertEqual(len(circle["points"]), 36)
        for x, y in circle["points"]:
            self.assertAlmostEqual(math.hypot(x - 320, y - 250), 72)

    def test_line_style(self):
        a = items(Scene().line((0, 0), (6, 8), arrow=True, color="amber", width=4))[0]
        self.assertEqual(
            (a["points"], a["arrow"], a["color"], a["width"]),
            ([[0, 0], [6, 8]], True, "amber", 4),
        )

    def test_match(self):
        s = (
            Scene()
            .tex("x+x", name="x")
            .match("x", "2x", trail=True, duration=1.2)
            .indicate("x")
        )
        self.assertEqual(
            [e["kind"] for e in items(s)[0]["effects"]], ["write", "match", "indicate"]
        )
        self.assertEqual(s.time, 3.2)

    def test_save(self):
        with TemporaryDirectory() as d:
            target = Path(d) / "lesson.json"
            s = Scene("Area").tex(r"\pi r^2").save(target)
            self.assertEqual(json.loads(target.read_text()), s.to_dict())

    def test_resume_serialized_tape(self):
        s = Scene.from_tape(Scene().wait(4).tex("x", name="a").to_dict()).match(
            "a", "0"
        )
        self.assertEqual(items(s)[0]["effects"][-1]["start"], 5)

    def test_bad_edit_is_atomic(self):
        s = Scene().wait(1)
        old = s.to_dict()
        with self.assertRaises(ValueError):
            s.tex("x", duration=-1)
        self.assertEqual(s.to_dict(), old)

    def test_invalid_coordinate(self):
        with self.assertRaises(ValueError):
            Scene().dot((0, math.inf))

    def test_no_boolean_seconds(self):
        with self.assertRaises(ValueError):
            Scene().wait(True)

    def test_reject_short_path(self):
        with self.assertRaises(ValueError):
            Scene().path([(1, 2)])

    def test_reject_unnamed_handle(self):
        with self.assertRaises(ValueError):
            Scene().dot([0, 0], draggable=True)

    def test_reject_duplicate_name(self):
        with self.assertRaises(ValueError):
            Scene().tex("x", name="a").tex("y", name="a")

    def test_reject_duplicate_cue(self):
        with self.assertRaises(ValueError):
            Scene().cue("one").wait().cue("one")

    def test_reject_duplicate_block(self):
        with self.assertRaises(ValueError):
            Scene().wait().block("main")

    def test_reserved_style(self):
        with self.assertRaises(ValueError):
            Scene().text("hi", kind="tex")

    def test_arc_boundary(self):
        with self.assertRaises(ValueError):
            Scene().tex("x", name="x").move("x", [1, 2], path_arc=math.tau)

    def test_reject_invalid_target(self):
        with self.assertRaises(ValueError):
            Scene().text("x", name="x").match("x", "y")

    def test_reject_legacy_input(self):
        with self.assertRaises(ValueError):
            Scene.from_tape({"version": 6})


class Notebook(TestCase):
    def test_no_execution_privileges_on_parent(self):
        f = frame(Scene()._repr_html_())
        self.assertEqual(
            set(f["sandbox"].split()), {"allow-scripts", "allow-downloads"}
        )
        self.assertIn("lyranim-autoload.global.js", f["srcdoc"])

    def test_inert_hostile_text(self):
        s = '</script><script>parent.alert("bad")</script>'
        f = frame(Scene(s).text(s)._repr_html_())
        self.assertEqual(f["title"], s)
        self.assertNotIn(s, f["srcdoc"])
        data = f["srcdoc"].split('type="application/json">')[1].split("</script>")[0]
        self.assertEqual(json.loads(data)["title"], s)

    def test_offline_script(self):
        with TemporaryDirectory() as d:
            p = Path(d) / "custom.js"
            p.write_text('let s="</script>"')
            h = frame(Scene().html(script=p))["srcdoc"]
            self.assertNotIn("https://", h)
            self.assertIn(r"<\/script>", h)

    def test_classroom_settings(self):
        f = frame(Scene().wait(2).html(mode="classroom", time=0.75, height=600))
        self.assertEqual(f["height"], "600")
        self.assertIn('mode="classroom" time="0.75"', f["srcdoc"])

    def test_no_script_protocol(self):
        with self.assertRaises(ValueError):
            Scene().html(script="javascript:void(0)")

    def test_render_bounds(self):
        with self.assertRaises(ValueError):
            Scene().html(time=3)

    def test_bad_mode(self):
        with self.assertRaises(ValueError):
            Scene().html(mode='"><p>')


class Manim(TestCase):
    def test_file(self):
        s = from_manim(Path(__file__).resolve().parents[2] / "examples/distribute.py")
        self.assertEqual(s.time, 4.5)
        self.assertEqual(items(s)[0]["effects"][1]["kind"], "match")

    def test_untrusted_top_level(self):
        src = "raise RuntimeError('Executed')\n" + program('self.add(MathTex("z"))')
        self.assertEqual(items(from_manim(src))[0]["value"], "z")

    def test_unknown_call_not_executed(self):
        with TemporaryDirectory() as d:
            file = Path(d) / "forbidden"
            with self.assertRaises(ValueError):
                from_manim(program(f'open({str(file)!r}, "w")'))
            self.assertFalse(file.exists())

    def test_multi_scene_selection(self):
        src = program("self.wait(2)", "A") + program("self.wait(3)", "B")
        self.assertEqual(from_manim(src, "B").time, 3)
        with self.assertRaises(ValueError):
            from_manim(src)

    def test_geometry(self):
        a = items(
            from_manim(program("self.play(Create(Arrow(LEFT, RIGHT, color=GREEN)))"))
        )[0]
        self.assertEqual(a["color"], "emerald")
        self.assertTrue(a["arrow"])
        self.assertEqual(a["points"], [[412.5, 270], [547.5, 270]])

    def test_repeat_independence(self):
        from_manim(program("a=Dot()\nself.add(a)"))
        with self.assertRaises(ValueError):
            from_manim(program("self.add(a)"))

    def test_negative_wait(self):
        with self.assertRaises(ValueError):
            from_manim(program("self.wait(-0.25)"))

    def test_no_construct(self):
        with self.assertRaises(ValueError):
            from_manim("class A(Scene): pass")

    def test_utf8_budget(self):
        with self.assertRaisesRegex(ValueError, "200 KB"):
            from_manim("#" + "λ" * 100001)
