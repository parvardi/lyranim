"""The offline parseTape port: accepts what the player accepts, rejects the rest."""

import copy
import math
from unittest import TestCase

from lyranim import Scene, TapeError, validate_tape
from lyranim.validate import EASES, first_error, is_valid_tape, tex_values


def tape(*items, **extra):
    t = dict(version=1, title="T", duration=2, blocks=[dict(id="main", start=0, height=540, items=list(items))])
    t.update(extra)
    return t


DOT = dict(kind="dot", at=[1, 2])


class Accepts(TestCase):
    def test_minimal(self):
        self.assertTrue(is_valid_tape(tape()))

    def test_json_text(self):
        self.assertEqual(validate_tape(Scene().tex("x").to_json())["version"], 1)

    def test_dual_theme_paint(self):
        self.assertTrue(is_valid_tape(tape(dict(DOT, color={"dark": "cyan", "light": "#123456"}))))

    def test_every_named_ease(self):
        for e in EASES:
            item = dict(DOT, effects=[dict(kind="create", start=0, duration=1, ease=e)])
            self.assertTrue(is_valid_tape(tape(item)), e)

    def test_bezier_ease(self):
        self.assertTrue(is_valid_tape(tape(dict(DOT, effects=[dict(kind="create", start=0, duration=1, ease=[0, 0.2, 1])]))))

    def test_redraw_nested_primitives(self):
        r = dict(kind="redraw", frames=[[DOT], [dict(DOT, at=[3, 4])]], range=[0, 1], timing=dict(start=0, duration=1))
        self.assertTrue(is_valid_tape(tape(r)))

    def test_cubic_path(self):
        c = [[0, 0], [1, 1], [2, 1], [3, 0]]
        self.assertTrue(is_valid_tape(tape(dict(kind="path", points=[[0, 0], [3, 0]], cubics=[c]))))

    def test_tex_values_include_match_targets(self):
        s = Scene().tex("a", name="a").match("a", "b")
        self.assertEqual(tex_values(s.to_dict()), ["a", "b"])


class Rejects(TestCase):
    def check(self, t, message):
        with self.assertRaisesRegex(TapeError, message):
            validate_tape(t)

    def test_version(self):
        self.check(dict(tape(), version=2), "Invalid LyranimTapeV1")

    def test_zero_duration(self):
        self.check(dict(tape(), duration=0), "Invalid LyranimTapeV1")

    def test_unknown_theme(self):
        self.check(tape(theme="neon"), "Unknown theme")

    def test_boolean_is_not_a_number(self):
        self.check(tape(dict(kind="dot", at=[True, 2])), "Invalid position")

    def test_unknown_paint(self):
        self.check(tape(dict(DOT, color="magenta")), "Unknown paint")

    def test_nested_redraw_cannot_hold_models(self):
        bad = dict(kind="redraw", frames=[[dict(kind="redraw")]], range=[0, 1], timing=dict(start=0, duration=1))
        self.check(tape(bad), "Unknown item")

    def test_unknown_effect(self):
        self.check(tape(dict(DOT, effects=[dict(kind="spin", start=0, duration=1)])), "Unknown effect")

    def test_unknown_ease(self):
        self.check(tape(dict(DOT, effects=[dict(kind="create", start=0, duration=1, ease="boing")])), "Invalid timing")

    def test_full_turn_arc(self):
        e = dict(kind="move", start=0, duration=1, to=[0, 0], pathArc=2 * math.pi)
        self.check(tape(dict(DOT, effects=[e])), "shorter than one turn")

    def test_match_requires_tex(self):
        e = dict(kind="match", start=0, duration=1, tex="x")
        self.check(tape(dict(kind="text", value="x", at=[0, 0], effects=[e])), "Missing target math")

    def test_draggable_needs_id(self):
        self.check(tape(dict(DOT, draggable=True)), "missing handle ID")

    def test_duplicate_timeline(self):
        self.check(tape(timeline=[dict(id="a", time=0), dict(id="a", time=1)]), "duplicate timeline")

    def test_cue_after_end(self):
        self.check(tape(timeline=[dict(id="a", time=3)]), "timeline")

    def test_slider_value_outside(self):
        self.check(tape(sliders=[dict(name="k", min=0, max=1, step=0.1, value=2)]), "Invalid slider")

    def test_block_order(self):
        t = tape()
        t["blocks"] = [dict(id="a", start=1, height=540, items=[]), dict(id="b", start=0, height=540, items=[])]
        self.check(t, "Invalid block b")

    def test_location_reported(self):
        t = tape(DOT, dict(DOT, opacity=2))
        with self.assertRaises(TapeError) as ctx:
            validate_tape(t)
        self.assertEqual(ctx.exception.where, "/blocks/0/items/1")

    def test_ball_requires_fill(self):
        self.check(tape(dict(kind="path", points=[[0, 0], [1, 1]], ball=True)), "Ball shading requires fill")

    def test_degenerate_sphere(self):
        m = dict(type="sphere", construction="medians", vertices=[[1, 0, 0], [2, 0, 0], [0, 1, 0]],
                 center=[0, 0], scale=1, timing=dict(start=0, duration=1))
        self.check(tape(dict(kind="model", model=m)), "Degenerate spherical triangle")

    def test_euclidean_honeycomb(self):
        m = dict(type="honeycomb", p=4, q=4, center=[0, 0], scale=1, timing=dict(start=0, duration=1))
        self.check(tape(dict(kind="model", model=m)), "Invalid hyperbolic tiling")

    def test_unknown_model(self):
        m = dict(type="hologram", center=[0, 0], scale=1, timing=dict(start=0, duration=1))
        self.check(tape(dict(kind="model", model=m)), "Unknown model")

    def test_ode_initial_outside_window(self):
        m = dict(type="ode", system="pendulum", initial=[5, 0], horizon=1, bounds=[-1, 1, -1, 1],
                 center=[0, 0], scale=1, timing=dict(start=0, duration=1))
        self.check(tape(dict(kind="model", model=m)), "outside phase window")

    def test_first_error_none_when_valid(self):
        self.assertIsNone(first_error(tape()))
        self.assertIn("Invalid", first_error(dict(tape(), version=7)))

    def test_does_not_mutate_input(self):
        t = tape(DOT)
        before = copy.deepcopy(t)
        validate_tape(t)
        self.assertEqual(t, before)
