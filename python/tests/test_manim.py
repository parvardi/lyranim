"""The ManimCE reader: geometry, timing, transforms, trackers, camera, diagnostics, CLI."""

import io
import json
import math
import subprocess
import sys
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase

from lyranim import __version__ as lyranim_version, decode_scene, from_manim, validate_tape
from lyranim.cli import main as cli
from lyranim import _manim as _manim_module
from lyranim.manim import translate

from .helpers import ROOT, items, program

EXAMPLES = ROOT / "examples" / "notebooks" / "manim"


def tape_of(body, **kw):
    return from_manim(program(body), **kw).to_dict()


def leaf(body, i=0):
    return tape_of(body)["blocks"][0]["items"][i]


def codes(body):
    return [d["code"] for d in translate(program(body)).diagnostics]


class Coordinates(TestCase):
    def test_origin_is_screen_center(self):
        self.assertEqual(leaf("self.add(Dot())")["at"], [480, 270])

    def test_up_is_screen_up(self):
        self.assertEqual(leaf("self.add(Dot(UP * 2 + RIGHT))")["at"], [547.5, 135])

    def test_dot_radius_in_pixels(self):
        self.assertEqual(leaf("self.add(Dot(radius=0.2))")["radius"], 13.5)

    def test_circle_default_color_is_manim_red(self):
        c = leaf("self.add(Circle(radius=2))")
        self.assertEqual(c["color"], "coral")
        self.assertTrue(c["closed"])
        self.assertAlmostEqual(max(p[0] for p in c["points"]), 480 + 135)

    def test_square_side(self):
        sq = leaf("self.add(Square(side_length=2, color=BLUE, fill_opacity=0.5))")
        xs = [p[0] for p in sq["points"]]
        self.assertEqual((min(xs), max(xs), sq["fill"], sq["fillOpacity"]), (412.5, 547.5, "cyan", 0.5))

    def test_line_dashed_and_double_arrow(self):
        self.assertEqual(leaf("self.add(DashedLine(LEFT, RIGHT))")["dash"], "8 7")
        self.assertEqual(leaf("self.add(DoubleArrow(LEFT, RIGHT))")["arrow"], "both")

    def test_explicit_buff_shortens_arrow(self):
        a = leaf("self.add(Arrow(LEFT, RIGHT, buff=0.5))")
        self.assertEqual(a["points"], [[446.25, 270], [513.75, 270]])

    def test_hex_and_named_colors(self):
        self.assertEqual(leaf('self.add(Dot(color="#ff8800"))')["color"], "#FF8800")
        self.assertEqual(leaf("self.add(Dot(color=BLUE_E))")["color"], "cyan")

    def test_unknown_color_is_an_error(self):
        self.assertIn("E-color", codes('self.add(Dot(color="chartreuse"))'))


class Text(TestCase):
    def test_mathtex_joins_parts_with_spaces(self):
        self.assertEqual(leaf('self.add(MathTex("a", "+", "b"))')["value"], "a + b")

    def test_font_size_mapping(self):
        self.assertEqual(leaf('self.add(MathTex("x", font_size=96))')["size"], 80)

    def test_tex_text_mode_wraps(self):
        self.assertEqual(leaf('self.add(Tex("Area $A=\\\\pi r^2$ here"))')["value"], "\\text{Area }A=\\pi r^2\\text{ here}")

    def test_text_kind(self):
        t = leaf('self.add(Text("Hello", font_size=30, color=YELLOW))')
        self.assertEqual((t["kind"], t["value"], t["color"]), ("text", "Hello", "amber"))

    def test_decimal_number(self):
        self.assertEqual(leaf("self.add(DecimalNumber(3.14159, num_decimal_places=3))")["value"], "3.142")

    def test_f_string(self):
        self.assertEqual(leaf('k = 3\nself.add(MathTex(f"k = {k * 2}"))')["value"], "k = 6")

    def test_to_edge_up(self):
        t = leaf('self.add(Text("T").to_edge(UP))')
        self.assertLess(t["at"][1], 80)

    def test_next_to_is_beside(self):
        a, b = tape_of('a = MathTex("x")\nb = MathTex("y").next_to(a, RIGHT)\nself.add(a, b)')["blocks"][0]["items"]
        self.assertGreater(b["at"][0], a["at"][0])
        self.assertEqual(b["at"][1], a["at"][1])

    def test_arrange_down_stacks(self):
        t = tape_of('g = VGroup(MathTex("a"), MathTex("b"), MathTex("c")).arrange(DOWN)\nself.add(g)')
        ys = [i["at"][1] for i in t["blocks"][0]["items"]]
        self.assertEqual(ys, sorted(ys))
        self.assertAlmostEqual(ys[1], 270)


class Timing(TestCase):
    def test_play_default_one_second(self):
        self.assertEqual(tape_of("self.play(Create(Circle()))")["duration"], 1)

    def test_run_time_and_wait(self):
        t = tape_of("c = Circle()\nself.play(Create(c), run_time=2.5)\nself.wait(0.5)\nself.play(FadeOut(c))")
        self.assertEqual([(e["kind"], e["start"], e["duration"]) for e in t["blocks"][0]["items"][0]["effects"]], [("create", 0, 2.5), ("fade", 3, 1)])

    def test_rate_func_becomes_ease(self):
        e = leaf("self.play(Create(Circle()), rate_func=linear)")["effects"][0]
        self.assertEqual(e["ease"], "linear")

    def test_lagged_start_staggers(self):
        t = tape_of("self.play(LaggedStart(*[Create(Dot(RIGHT * i)) for i in range(3)], lag_ratio=0.5))")
        self.assertEqual([i["effects"][0]["start"] for i in t["blocks"][0]["items"]], [0, 0.5, 1.0])
        self.assertEqual(t["duration"], 2)

    def test_succession_is_sequential(self):
        t = tape_of("a, b = Dot(), Dot(UP)\nself.play(Succession(Create(a), Create(b)))")
        self.assertEqual([i["effects"][0]["start"] for i in t["blocks"][0]["items"]], [0, 1])

    def test_for_loop_unrolls(self):
        t = tape_of("for i in range(4):\n    self.play(Create(Dot(RIGHT * i)), run_time=0.5)")
        self.assertEqual(len(t["blocks"][0]["items"]), 4)
        self.assertEqual(t["duration"], 2)

    def test_helper_method(self):
        src = (
            "from manim import *\nclass H(Scene):\n"
            "    def label(self, s, p):\n        return MathTex(s).move_to(p)\n"
            "    def construct(self):\n        self.add(self.label('z', UP))\n"
        )
        self.assertEqual(items(from_manim(src))[0]["at"], [480, 202.5])

    def test_remove_fades_instantly(self):
        e = leaf("d = Dot()\nself.add(d)\nself.wait()\nself.remove(d)")["effects"]
        self.assertEqual(e[-1], dict(kind="fade", start=1, duration=0))


class Transforms(TestCase):
    def test_matching_tex_becomes_match(self):
        t = tape_of('a = MathTex("x+y")\nb = MathTex("y+x")\nself.play(Write(a))\nself.play(TransformMatchingTex(a, b))')
        e = t["blocks"][0]["items"][0]["effects"][1]
        self.assertEqual((e["kind"], e["tex"], e["unmatched"]), ("match", "y+x", "fade"))
        self.assertEqual(len(t["blocks"][0]["items"]), 1)

    def test_target_name_follows_source(self):
        t = tape_of('a = MathTex("1")\nb = MathTex("2")\nself.add(a)\nself.play(ReplacementTransform(a, b))\nself.play(FadeOut(b))')
        kinds = [e["kind"] for e in t["blocks"][0]["items"][0]["effects"]]
        self.assertEqual(kinds, ["write", "match", "fade"])

    def test_transform_moves_when_positions_differ(self):
        t = tape_of('a = MathTex("1")\nb = MathTex("2").shift(UP)\nself.add(a)\nself.play(Transform(a, b))')
        self.assertIn(dict(kind="move", start=0, duration=1, to=[480, 202.5]), t["blocks"][0]["items"][0]["effects"])

    def test_shape_transform_morphs(self):
        e = leaf("c = Circle()\ns = Square()\nself.add(c)\nself.play(Transform(c, s))")["effects"][-1]
        self.assertEqual((e["kind"], len(e["to"][0]["points"]), e["to"][0]["closed"]), ("morph", 4, True))

    def test_mixed_kinds_cross_fade(self):
        t = tape_of('d = Dot()\nm = MathTex("x")\nself.add(d)\nself.play(Transform(d, m))')
        a, b = t["blocks"][0]["items"]
        self.assertEqual((a["effects"][-1]["kind"], b["effects"][-1]["kind"]), ("fade", "write"))

    def test_readding_after_fade_makes_fresh_item(self):
        t = tape_of("d = Dot()\nself.play(FadeIn(d))\nself.play(FadeOut(d))\nself.play(FadeIn(d))")
        self.assertEqual(len(t["blocks"][0]["items"]), 2)
        validate_tape(t)


class Animate(TestCase):
    def test_shift_moves(self):
        e = leaf('m = MathTex("x")\nself.add(m)\nself.play(m.animate.shift(RIGHT * 2), run_time=2)')["effects"][-1]
        self.assertEqual(e, dict(kind="move", start=0, duration=2, to=[615, 270], pathArc=0))

    def test_path_arc(self):
        e = leaf("d = Dot()\nself.add(d)\nself.play(d.animate.move_to(UP), path_arc=PI / 2)")["effects"][-1]
        self.assertAlmostEqual(e["pathArc"], math.pi / 2, places=5)

    def test_path_animate_morphs_rotation(self):
        e = leaf("s = Square()\nself.add(s)\nself.play(s.animate.rotate(PI / 4))")["effects"][-1]
        self.assertEqual(e["kind"], "morph")
        self.assertAlmostEqual(e["to"][0]["points"][0][0], 480 - 67.5 * math.sqrt(2), places=5)
        self.assertAlmostEqual(e["to"][0]["points"][0][1], 270, places=5)

    def test_group_animate_moves_every_member(self):
        t = tape_of('g = VGroup(Dot(), Dot(UP))\nself.add(g)\nself.play(g.animate.shift(DOWN))')
        self.assertEqual([i["effects"][-1]["to"][1] for i in t["blocks"][0]["items"]], [337.5, 270])

    def test_color_animation_warns(self):
        self.assertIn("W-style-animation", codes("d = Dot()\nself.add(d)\nself.play(d.animate.set_color(RED))"))

    def test_static_shift_on_screen_is_instant_move(self):
        e = leaf("d = Dot()\nself.add(d)\nself.wait()\nd.shift(UP)")["effects"][-1]
        self.assertEqual((e["kind"], e["start"], e["duration"]), ("move", 1, 0))

    def test_apply_matrix_shears_plane(self):
        t = tape_of("p = NumberPlane(x_range=[-2, 2], y_range=[-2, 2])\nself.add(p)\nself.play(ApplyMatrix([[1, 1], [0, 1]], p))")
        morphs = [i for i in t["blocks"][0]["items"] if i["effects"][-1]["kind"] == "morph"]
        self.assertTrue(morphs)
        validate_tape(t)


def settled_points(item):
    """A path's absolute points after all effects, as the player draws them."""
    base = item["points"]
    pts, off = base, [0, 0]
    for e in item.get("effects", []):
        if e["kind"] == "morph":
            pts = e["to"][-1]["points"]
        elif e["kind"] == "move":
            off = [e["to"][0] - base[0][0], e["to"][1] - base[0][1]]
    return [[x + off[0], y + off[1]] for x, y in pts]


def centre(points):
    xs, ys = [p[0] for p in points], [p[1] for p in points]
    return [(min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2]


class ChainedMotion(TestCase):
    """Each positioning method starts from where earlier animations left a shape."""

    def test_chained_animations_keep_the_moved_centre(self):
        x = leaf("s = Square().shift(UP)\nself.play(s.animate.move_to(LEFT))\nself.play(s.animate.shift(RIGHT*2))")
        moves = [e for e in x["effects"] if e["kind"] == "move"]
        self.assertEqual([e["to"] for e in moves], [[345, 202.5], [480, 202.5]])
        self.assertNotIn("morph", [e["kind"] for e in x["effects"]])
        self.assertEqual(centre(settled_points(x)), [547.5, 270])

    def test_chained_shifts_of_a_dot_accumulate(self):
        e = leaf("d = Dot()\nself.add(d)\nself.play(d.animate.shift(RIGHT))\nself.play(d.animate.shift(UP))")["effects"][-1]
        self.assertEqual(e["to"], [547.5, 202.5])

    def test_get_center_follows_an_animated_shape(self):
        t = tape_of("s = Square()\nself.play(s.animate.shift(RIGHT))\nself.add(Dot(s.get_center()))")
        self.assertEqual(t["blocks"][0]["items"][1]["at"], [547.5, 270])

    def test_morph_after_move_is_relative_to_the_offset(self):
        x = leaf("s = Square()\nself.add(s)\nself.play(s.animate.shift(RIGHT*2))\nself.play(s.animate.rotate(PI / 4))")
        self.assertEqual([e["kind"] for e in x["effects"]][-2:], ["move", "morph"])
        c = centre(settled_points(x))
        self.assertAlmostEqual(c[0], 615, places=6)
        self.assertAlmostEqual(c[1], 270, places=6)

    def test_static_shift_after_animation_starts_from_the_moved_shape(self):
        x = leaf("s = Square()\nself.add(s)\nself.play(s.animate.shift(RIGHT))\ns.shift(UP)")
        self.assertEqual(centre(settled_points(x)), [547.5, 202.5])
        validate_tape(tape_of("s = Square()\nself.add(s)\nself.play(s.animate.shift(RIGHT))\ns.shift(UP)"))


class Axes(TestCase):
    def test_plot_samples_function(self):
        t = tape_of("ax = Axes(x_range=[-2, 2, 1], y_range=[0, 4, 1])\ng = ax.plot(lambda x: x ** 2, color=BLUE)\nself.add(ax, g)")
        graph = [i for i in t["blocks"][0]["items"] if i.get("id") == "g"][0]
        self.assertEqual((len(graph["points"]), graph["color"]), (201, "cyan"))
        self.assertAlmostEqual(graph["points"][100][0], 480)

    def test_c2p_matches_manim_layout(self):
        t = tape_of("ax = Axes(x_range=[0, 10, 1], y_range=[0, 6, 1], x_length=10, y_length=6)\nself.add(Dot(ax.c2p(10, 6)))")
        self.assertEqual(t["blocks"][0]["items"][0]["at"], [480 + 5 * 67.5, 270 - 3 * 67.5])

    def test_riemann_rectangles(self):
        t = tape_of("ax = Axes(x_range=[0, 2, 1], y_range=[0, 4, 1])\ng = ax.plot(lambda x: x * x)\nr = ax.get_riemann_rectangles(g, x_range=[0, 2], dx=0.25)\nself.add(r)")
        self.assertEqual(len(t["blocks"][0]["items"]), 8)

    def test_numpy_math(self):
        t = tape_of("ax = Axes()\ng = ax.plot(lambda x: np.sin(x) * np.exp(-x / 4))\nself.add(g)")
        validate_tape(t)

    def test_pole_is_diagnosed(self):
        self.assertIn("E-eval", codes("ax = Axes()\ng = ax.plot(lambda x: 1 / x)\nself.add(g)"))


class Trackers(TestCase):
    SRC = (
        "t = ValueTracker(0)\n"
        "d = always_redraw(lambda: Dot(RIGHT * t.get_value()))\n"
        "self.add(d)\n"
        "self.wait(1)\n"
        "self.play(t.animate.set_value(4), run_time=2, rate_func=linear)\n"
    )

    def test_redraw_keyframes_follow_tracker(self):
        r = leaf(self.SRC)
        self.assertEqual(r["kind"], "redraw")
        self.assertEqual(r["timing"], dict(start=1, duration=2, ease="linear"))
        self.assertEqual(len(r["frames"]), 49)
        self.assertEqual(r["frames"][0][0]["at"], [480, 270])
        self.assertEqual(r["frames"][-1][0]["at"], [750, 270])
        self.assertEqual(r["frames"][24][0]["at"], [615, 270])

    def test_redraw_reveals_when_added(self):
        self.assertEqual(leaf("self.wait(2)\n" + self.SRC)["effects"], [dict(kind="create", start=2, duration=0)])

    def test_static_redraw_single_frame(self):
        self.assertEqual(len(leaf("d = always_redraw(lambda: Dot())\nself.add(d)\nself.wait()")["frames"]), 1)

    def test_redraw_follows_moving_dot(self):
        src = "a = Dot()\nl = always_redraw(lambda: Line(ORIGIN, a.get_center()))\nself.add(a, l)\nself.play(a.animate.shift(RIGHT * 2), rate_func=linear)"
        r = tape_of(src)["blocks"][0]["items"][1]
        self.assertEqual(r["frames"][-1][0]["points"][-1], [615, 270])

    def test_increment_value(self):
        r = leaf("t = ValueTracker(1)\nd = always_redraw(lambda: Dot(UP * t.get_value()))\nself.add(d)\nself.play(t.animate.increment_value(1))")
        self.assertEqual(r["frames"][-1][0]["at"], [480, 135])

    def test_updater_has_actionable_hint(self):
        d = [x for x in translate(program("d = Dot()\nd.add_updater(lambda m: m)")).diagnostics if x["code"] == "E-updater"][0]
        self.assertEqual(d["line"], 5)
        self.assertIn("always_redraw", d["hint"])


class Camera(TestCase):
    def test_moving_camera_focus(self):
        src = (
            "from manim import *\nclass C(MovingCameraScene):\n    def construct(self):\n"
            "        d = Dot(RIGHT * 2)\n        self.add(d)\n"
            "        self.play(self.camera.frame.animate.scale(0.5).move_to(d))\n"
            "        self.play(self.camera.frame.animate.move_to(ORIGIN).scale(2))\n"
        )
        f = from_manim(src).to_dict()["blocks"][0]["focus"]
        self.assertEqual(f[0], dict(center=[615, 270], zoom=2, start=0, duration=1))
        self.assertEqual((f[1]["center"], f[1]["zoom"]), ([480, 270], 1))


class Diagnostics(TestCase):
    def test_lenient_keeps_good_statements(self):
        r = translate(program("self.add(Dot())\nx = mystery()\nself.add(Circle())"))
        self.assertEqual(len(r.scene.to_dict()["blocks"][0]["items"]), 2)
        self.assertEqual([(d["line"], d["code"]) for d in r.errors], [(5, "E-undefined-name")])

    def test_dependency_errors_name_the_origin(self):
        r = translate(program("x = mystery()\nself.add(x)"))
        dep = [d for d in r.errors if d["code"] == "E-skipped-dependency"][0]
        self.assertIn("line 4", dep["message"])

    def test_strict_lists_every_error(self):
        with self.assertRaises(ValueError) as ctx:
            translate(program("a = nope()\nb = nada()"), strict=True)
        self.assertIn(":4:", str(ctx.exception))
        self.assertIn(":5:", str(ctx.exception))

    def test_submobject_hint(self):
        d = translate(program('m = MathTex("a", "b")\nself.add(m[0])')).errors[0]
        self.assertEqual(d["code"], "E-submobject")
        self.assertIn("TransformMatchingTex", d["hint"])

    def test_three_d_scene_rejected_with_alternative(self):
        r = translate("from manim import *\nclass S(ThreeDScene):\n    def construct(self):\n        pass\n")
        self.assertIsNone(r.scene)
        self.assertIn("lyranim.models", r.errors[0]["hint"])

    def test_syntax_error_has_line(self):
        r = translate("class A(Scene):\n    def construct(self):\n        self.play(\n")
        self.assertEqual(r.errors[0]["code"], "E-syntax")
        self.assertGreater(r.errors[0]["line"], 0)

    def test_collision_warning(self):
        r = translate(program('a = MathTex("x^2 + y^2")\nb = MathTex("z^2")\nself.add(a, b)'))
        self.assertIn("W-collision", [d["code"] for d in r.warnings])

    def test_no_collision_when_separated(self):
        r = translate(program('a = MathTex("x^2 + y^2")\nb = MathTex("z^2").next_to(a, DOWN)\nself.add(a, b)'))
        self.assertNotIn("W-collision", [d["code"] for d in r.diagnostics])

    def test_no_collision_after_fade(self):
        r = translate(program('a = MathTex("x")\nself.play(FadeIn(a))\nself.play(FadeOut(a))\nb = MathTex("y")\nself.play(FadeIn(b))'))
        self.assertNotIn("W-collision", [d["code"] for d in r.diagnostics])

    def test_report_format(self):
        r = translate(program("x = nope()"), filename="scene.py")
        self.assertTrue(r.report().startswith("scene.py:4:13: error E-undefined-name"))

    def test_module_constants_evaluated_not_executed(self):
        src = "from manim import *\nSIZE = 2 * 3\n" + program("self.add(Square(side_length=SIZE))", header="")
        sq = items(from_manim(src))[0]
        self.assertEqual(max(p[0] for p in sq["points"]) - min(p[0] for p in sq["points"]), 6 * 67.5)

    def test_metadata_maps_ids_to_lines(self):
        t = tape_of('eq = MathTex("x")\nself.add(eq)')
        self.assertEqual(t["metadata"]["manim"]["lines"], {"eq": 4})


class Examples(TestCase):
    def test_every_example_translates_to_a_valid_tape(self):
        for path in sorted(EXAMPLES.glob("*.py")):
            r = translate(path)
            self.assertIsNotNone(r.scene, path.name)
            validate_tape(r.scene.to_dict())

    def test_clean_examples_have_no_errors(self):
        for name in ("pythagoras", "tracker", "transforms"):
            self.assertEqual(translate(EXAMPLES / f"{name}.py").errors, [], name)

    def test_unsupported_example_reports_three_lines(self):
        self.assertEqual([d["line"] for d in translate(EXAMPLES / "unsupported.py").errors], [8, 10, 12])


class CommandLine(TestCase):
    def run_cli(self, *argv):
        out, err = io.StringIO(), io.StringIO()
        with redirect_stdout(out), redirect_stderr(err):
            code = cli(list(argv))
        return code, out.getvalue(), err.getvalue()

    def test_convert_writes_four_files_and_link(self):
        with TemporaryDirectory() as d:
            code, out, _ = self.run_cli("convert-manim", str(EXAMPLES / "transforms.py"), "-o", d)
            self.assertEqual(code, 0)
            names = sorted(p.name for p in Path(d).iterdir())
            self.assertEqual(names, ["transforms.html", "transforms.json", "transforms.lyranim.ts", "transforms.tex"])
            self.assertTrue(out.strip().startswith("https://parvardi.github.io/lyranim/#scene="))
            self.assertEqual(decode_scene(out.strip())["tape"], json.loads((Path(d) / "transforms.json").read_text()))

    def test_partial_exit_code(self):
        with TemporaryDirectory() as d:
            code, _, err = self.run_cli("convert-manim", str(EXAMPLES / "unsupported.py"), "-o", d)
            self.assertEqual(code, 2)
            self.assertIn("unsupported.py:10:9: error E-updater", err)

    def test_strict_writes_nothing(self):
        with TemporaryDirectory() as d:
            code, out, _ = self.run_cli("convert-manim", str(EXAMPLES / "unsupported.py"), "--strict", "-o", d)
            self.assertEqual((code, out, list(Path(d).iterdir())), (1, "", []))

    def test_validate_command(self):
        with TemporaryDirectory() as d:
            good, bad = Path(d) / "good.json", Path(d) / "bad.json"
            good.write_text(json.dumps(tape_of("self.add(Dot())")))
            bad.write_text(json.dumps({"version": 1}))
            code, out, _ = self.run_cli("validate", str(good), str(bad))
            self.assertEqual(code, 1)
            self.assertIn("good.json: ok", out)

    def test_module_entry_point(self):
        proc = subprocess.run([sys.executable, "-m", "lyranim", "--version"], capture_output=True, text=True, cwd=str(ROOT / "python"))
        self.assertEqual(proc.stdout.strip(), "lyranim " + lyranim_version)

    def test_npm_stdin_contract(self):
        proc = subprocess.run(
            [sys.executable, "-I", str(Path(_manim_module.__file__))],
            input=(ROOT / "examples" / "distribute.py").read_text(),
            capture_output=True,
            text=True,
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(json.loads(proc.stdout)["title"], "Distribute")
