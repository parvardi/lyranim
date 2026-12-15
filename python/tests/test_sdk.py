"""Builder parity features: models, sliders, redraws, proofs, narration, exports."""

import hashlib
import json
import math
import re
import struct
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase

import lyranim
from lyranim import (
    Axes,
    CalcChainBoard,
    ProofGoalCard,
    Scene,
    decode_scene,
    models,
    parse_webvtt,
    science,
    validate_tape,
    word_offsets,
)
from lyranim.plot import nice_ticks

from .helpers import embedded_tape, iframe, items

TRI = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]


class Models(TestCase):
    def test_sphere_occlusion_scene(self):
        s = Scene().model(models.sphere(TRI, "lunes", camera=models.camera(phi=0.5, projection="perspective", focal=6)), scale=150)
        m = items(s)[0]["model"]
        self.assertEqual((m["type"], m["construction"], m["camera"]["projection"]), ("sphere", "lunes", "perspective"))
        self.assertEqual(m["timing"], dict(start=0, duration=4))
        s.validate()

    def test_hyperbolic_tiling(self):
        Scene().model(models.honeycomb(5, 4, layers=3, target=(0.2, 0.1), rotation=0.3), scale=200).validate()

    def test_hyperbolic_condition(self):
        with self.assertRaises(ValueError):
            models.honeycomb(4, 4)

    def test_mesh_surface_faces(self):
        faces = models.surface(lambda x, y: x * x - y * y, resolution=3)
        self.assertEqual(len(faces), 9)
        self.assertTrue(all(re.fullmatch(r"#[0-9A-F]{6}", f["color"]) for f in faces))
        Scene().model(models.mesh(faces, end=models.camera(theta=2)), scale=120).validate()

    def test_builtin_surface(self):
        Scene().model(models.mesh("torus", flux=True)).validate()
        with self.assertRaises(ValueError):
            models.mesh("klein")

    def test_ode_named_and_draggable(self):
        s = Scene().model(models.ode("lorenz", [1, 1, 1], 20, handle="seed"))
        self.assertEqual(items(s)[0]["model"]["handle"], "seed")
        s.validate()
        with self.assertRaises(ValueError):
            models.ode("lorenz", [1, 1], 20)

    def test_custom_phase_portrait(self):
        spec = models.phase_portrait(lambda p: (p[1], -p[0]), [-2, 2, -2, 2], [1, 0], 6, resolution=8)
        self.assertEqual(len(spec["system"]["vectors"]), 9)
        Scene().model(spec, scale=80).validate()

    def test_crystal_perovskite(self):
        st = science.cubic_perovskite()
        self.assertEqual([a["element"] for a in st["atoms"]], ["Ca", "Ti", "O", "O", "O"])
        Scene().model(models.crystal(st, cell=True), scale=40).validate()

    def test_crystal_needs_basis(self):
        with self.assertRaises(ValueError):
            models.crystal({"atoms": [], "bonds": []})

    def test_linear_matrix(self):
        Scene().model(models.linear([[2, 1], [1, 2]], domain=[-3, 3, -3, 3])).validate()

    def test_dirichlet_phasors(self):
        Scene().model(models.phasors(0.5, 200, alternating=True, trail=True, readout=(700, 80))).validate()

    def test_phasor_term_bound(self):
        with self.assertRaises(ValueError):
            models.phasors(0.5, 5000)

    def test_conformal_and_sums(self):
        s = Scene().model(models.conformal("exp", [-1, 1, -3, 3], divisions=12)).model(models.sums("bell", (-2, 2), "trapezoid"))
        s.validate()

    def test_fourier(self):
        square = [[1, 1], [-1, 1], [-1, -1], [1, -1], [1, 1]]
        Scene().model(models.fourier([square], 32, circles=8)).validate()

    def test_draggable_triangle_model(self):
        s = Scene().model(models.triangle([[300, 380], [620, 400], [470, 150]], staged=True), scale=1)
        self.assertEqual(items(s)[0]["model"]["handles"], ["A", "B", "C"])
        s.validate()

    def test_walk_from_rk45_orbit(self):
        orbit = science.rk45(science.pendulum, [2, 0], 10).sample(50)
        Scene().model(models.walk(orbit, trail=True), scale=60).validate()

    def test_tikz_model(self):
        Scene().model(models.tikz(r"\draw (0,0) -- (1,1);", draggable=False)).validate()

    def test_model_slider_binding(self):
        s = Scene().slider("t", 0, 1, value=0.25).model(models.sums("sine", (0, 3)), slider="t", range=(0, 1))
        self.assertEqual(items(s)[0]["model"]["slider"], "t")
        with self.assertRaisesRegex(ValueError, "Define slider"):
            Scene().model(models.sums("sine", (0, 3)), slider="nope")

    def test_model_advances_clock(self):
        self.assertEqual(Scene().model(models.tusi(spatial=True), duration=3).time, 3)


class Interactivity(TestCase):
    def test_slider_defaults(self):
        s = Scene().slider("k", 0, 2, label="k").to_dict()
        self.assertEqual(s["sliders"], [dict(name="k", min=0, max=2, step=0.02, value=0, label="k")])

    def test_slider_rejects_value_outside(self):
        with self.assertRaises(ValueError):
            Scene().slider("k", 0, 1, value=2)

    def test_duplicate_slider(self):
        with self.assertRaises(ValueError):
            Scene().slider("k").slider("k")

    def test_animate_value_redraw(self):
        s = Scene().slider("a", -1, 1).animate_value(
            lambda a: [dict(kind="dot", at=[480 + 100 * a, 270])], -1, 1, frames=10, slider="a", range=(-1, 1)
        )
        r = items(s)[0]
        self.assertEqual((r["kind"], len(r["frames"]), r["slider"]), ("redraw", 11, "a"))
        self.assertEqual(r["frames"][0][0]["at"], [380, 270])
        s.validate()

    def test_draggable_polygon_docks_edges(self):
        s = Scene().draggable_polygon({"A": (100, 400), "B": (400, 420), "C": (250, 150)})
        it = items(s)
        dots = [p for p in it if p["kind"] == "dot"]
        edges = [p for p in it if p["kind"] == "path"]
        self.assertTrue(all(d["draggable"] for d in dots))
        self.assertEqual([(e["dock"]["from"], e["dock"]["to"]) for e in edges], [("A", "B"), ("B", "C"), ("C", "A")])
        s.validate()

    def test_link_between_items(self):
        s = Scene().tex("a", name="a", at=(100, 100)).tex("b", name="b", at=(300, 100)).link("a", "b")
        self.assertEqual(items(s)[-1], dict(kind="arrow", **{"from": "a", "to": "b"}, effects=[dict(kind="create", start=2, duration=0.5)]))

    def test_focus_camera(self):
        s = Scene().focus((300, 200), 2, duration=1.5)
        self.assertEqual(s.to_dict()["blocks"][0]["focus"][0]["zoom"], 2)
        self.assertEqual(s.time, 1.5)


class Effects(TestCase):
    def test_match_options(self):
        s = Scene().tex("a+b", name="e").match("e", "b+a", unmatched="scale", substitutions={"a": "b"}, ease="linear")
        e = items(s)[0]["effects"][-1]
        self.assertEqual((e["unmatched"], e["substitutions"], e["ease"]), ("scale", {"a": "b"}, "linear"))

    def test_bad_ease(self):
        with self.assertRaisesRegex(ValueError, "Unknown easing"):
            Scene().tex("x", ease="boing")

    def test_along_route(self):
        s = Scene().dot((0, 0), name="p").along("p", [(0, 0), (50, 50), (100, 0)], duration=2)
        self.assertEqual(items(s)[0]["effects"][-1]["route"]["points"][1], [50, 50])

    def test_morph_changes_path_count(self):
        s = Scene().line((0, 0), (10, 0), name="l").morph("l", [[(0, 0), (5, 5)], [(5, 5), (10, 0)]])
        self.assertEqual(len(items(s)[0]["effects"][-1]["to"]), 2)
        s.validate()

    def test_cancel_terms(self):
        s = Scene().tex(r"\htmlId{a}{x}+y", name="t").cancel("t", ["a"])
        self.assertEqual(items(s)[0]["effects"][-1], dict(kind="cancel", start=1, duration=0.6, ids=["a"]))


class Proofs(TestCase):
    STATES = [
        dict(at=0, tactic="induction n", goal="P(n)", remaining=2),
        dict(at=1, tactic="case zero", goal="P(0)"),
        dict(at=2, tactic="simp", goal=None),
    ]

    def test_goal_card_in_scene(self):
        s = Scene().proof_goal_card(self.STATES)
        self.assertEqual(s.time, 2.38)
        s.validate()

    def test_goal_count_consistency(self):
        with self.assertRaisesRegex(ValueError, "pending goal"):
            ProofGoalCard([dict(at=0, tactic="t", goal=None, remaining=1)])

    def test_increasing_times(self):
        with self.assertRaisesRegex(ValueError, "increasing"):
            ProofGoalCard([dict(at=1, tactic="a", goal="x"), dict(at=1, tactic="b", goal="y")])

    def test_calc_chain_relations(self):
        out = CalcChainBoard("x", [dict(at=1, relation="≤", tex="y"), dict(at=2, relation="≡", tex="z")])
        self.assertEqual([p["value"] for p in out if p.get("color") == "cyan"], ["\\le", "\\equiv"])

    def test_calc_chain_bad_relation(self):
        with self.assertRaises(ValueError):
            CalcChainBoard("x", [dict(at=1, relation="≠", tex="y")])

    def test_add_rejects_duplicate_ids(self):
        p = dict(kind="dot", at=[0, 0], id="a")
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            Scene().add([p, p])

    def test_add_is_validated(self):
        with self.assertRaises(ValueError):
            Scene().add(dict(kind="dot", at=[0, 0], color="plaid"))


class Narration(TestCase):
    def test_vtt_round_trip_with_cue(self):
        s = Scene().narrate("Find the factor", 1.5, cue="start").wait(1.8)
        s.narrate("Expand both products", 1.7, cue="expand", words=[1.8, 2.45, 2.9])
        words = parse_webvtt(s.to_webvtt())
        self.assertEqual([w.get("cue") for w in words if "cue" in w], ["start", "expand"])
        self.assertEqual([round(w["start"], 3) for w in words[3:]], [1.8, 2.45, 2.9])
        self.assertEqual([c["id"] for c in s.to_dict()["timeline"]], ["start", "expand"])

    def test_duration_covers_narration(self):
        self.assertEqual(Scene().narrate("a b c d e").to_dict()["duration"], 2.0)

    def test_overlap_rejected(self):
        with self.assertRaisesRegex(ValueError, "overlaps"):
            Scene().narrate("one two", 2).narrate("three")

    def test_escape_markup(self):
        s = Scene().narrate("x <b> & y")
        self.assertIn("&lt;b&gt; &amp;", s.to_webvtt())
        self.assertEqual([w["text"] for w in parse_webvtt(s.to_webvtt())], ["x", "<b>", "&", "y"])

    def test_hour_timestamps(self):
        s = Scene().wait(3725.5).narrate("late")
        self.assertIn("01:02:05.500 --> 01:02:05.900", s.to_webvtt())

    def test_word_offsets(self):
        w = word_offsets("a b", [0, 0.5], 1, cue="c")
        self.assertEqual(w, [dict(text="a", start=0, end=0.5, cue="c"), dict(text="b", start=0.5, end=1)])

    def test_reject_reversed_vtt(self):
        with self.assertRaises(ValueError):
            parse_webvtt("WEBVTT\n\n00:02.000 --> 00:01.000\nx\n")

    def test_survives_from_tape(self):
        s = Scene().narrate("hello there", cue="hi")
        self.assertEqual(Scene.from_tape(s.to_dict()).to_webvtt(), s.to_webvtt())


class Sharing(TestCase):
    def test_permalink_round_trip(self):
        s = Scene("Permalink π").tex("e^{i\\pi}+1=0")
        url = s.to_studio_url(time=0.5, mode="classroom")
        self.assertTrue(url.startswith("https://parvardi.github.io/lyranim/#scene="))
        view = decode_scene(url)
        self.assertEqual((view["tape"], view["time"], view["mode"]), (s.to_dict(), 0.5, "classroom"))

    def test_fragment_is_url_safe(self):
        frag = Scene().tex("?&#/+=" * 40).to_fragment()
        self.assertRegex(frag, r"^#scene=[A-Za-z0-9_-]+$")

    def test_bad_view_rejected(self):
        with self.assertRaisesRegex(ValueError, "Invalid shared view"):
            Scene().to_studio_url(time=99)

    def test_state_params_need_slider(self):
        with self.assertRaisesRegex(ValueError, "geometry"):
            Scene().to_studio_url(state=dict(params={"k": 1}, points={}, orbit=[0, 0]))

    def test_custom_base(self):
        self.assertTrue(Scene().to_studio_url(base="http://127.0.0.1:3102/#old").startswith("http://127.0.0.1:3102/#scene="))

    def test_decode_rejects_garbage(self):
        with self.assertRaises(ValueError):
            decode_scene("#scene=$$$")


class Exports(TestCase):
    def test_tikz_document(self):
        s = Scene("Tri & co").polygon([(100, 100), (300, 100), (200, 300)], color="amber", fill="amber", fillOpacity=0.2).tex("a^2", at=(200, 180))
        doc = s.to_tikz()
        self.assertIn("\\documentclass[tikz,border=8pt]{standalone}", doc)
        self.assertIn("\\filldraw[", doc)
        self.assertIn("-- cycle;", doc)
        self.assertIn("$\\displaystyle a^2$", doc)
        self.assertIn("Tri \\& co", doc)

    def test_tikz_mid_frame_draws_partial_path(self):
        s = Scene().line((0, 0), (100, 0), duration=2)
        mid = s.to_tikz(1)
        self.assertIn("(0,0) -- (50,0)", mid)

    def test_tikz_after_fade_omits_item(self):
        s = Scene().dot((10, 10), name="d").fade("d")
        self.assertNotIn("circle", s.to_tikz())

    def test_tikz_move_with_arc(self):
        s = Scene().dot((0, 0), name="d").move("d", (100, 0), path_arc=math.pi / 2)
        self.assertIn("(100,0) circle", s.to_tikz())

    def test_tikz_unsafe_tex(self):
        with self.assertRaisesRegex(ValueError, "Unsafe"):
            Scene().tex(r"\input{/etc/passwd}").to_tikz()

    def test_tikz_marks_models(self):
        self.assertIn("% model 'honeycomb'", Scene().model(models.honeycomb(7, 3)).to_tikz())

    def test_standalone_html(self):
        s = Scene("</title><script>x</script>").tex("<b>")
        doc = s.to_html_document(mode="classroom")
        self.assertTrue(doc.startswith("<!doctype html>"))
        self.assertNotIn("<script>x</script>", doc)
        self.assertEqual(embedded_tape(doc), s.to_dict())

    def test_html_offline_inlines_script(self):
        with TemporaryDirectory() as d:
            js = Path(d) / "auto.js"
            js.write_text("window.ok='</script>'")
            doc = Scene().to_html_document(script=js)
            self.assertIn("<\\/script>", doc)
            self.assertNotIn("https://", doc)

    def test_typescript_module(self):
        ts = Scene("TS").tex("x").to_typescript(source="demo.py")
        self.assertIn('import { parseTape, type LyranimTapeV1 } from "lyranim"', ts)
        body = ts.split("parseTape(", 1)[1].rsplit(")\nexport default", 1)[0]
        self.assertEqual(json.loads(body)["title"], "TS")

    def test_save_helpers(self):
        with TemporaryDirectory() as d:
            s = Scene().narrate("hi").tex("x")
            s.save_html(Path(d) / "a.html").save_tikz(Path(d) / "a.tex").save_webvtt(Path(d) / "a.vtt")
            self.assertTrue((Path(d) / "a.vtt").read_text().startswith("WEBVTT"))


class Notebooks(TestCase):
    def test_mimebundle(self):
        b = Scene("M").tex("x")._repr_mimebundle_()
        self.assertEqual(set(b), {"text/html", "text/plain", "application/vnd.lyranim.tape.v1+json"})
        validate_tape(b["application/vnd.lyranim.tape.v1+json"])

    def test_mimebundle_include(self):
        self.assertEqual(set(Scene()._repr_mimebundle_(include={"text/html"})), {"text/html"})

    def test_marimo_protocol(self):
        mime, html = Scene()._mime_()
        self.assertEqual(mime, "text/html")
        self.assertIn("sandbox=", html)

    def test_iframe_payload_is_valid_tape(self):
        s = Scene().slider("k").model(models.phasors(0.5, 10), slider="k")
        doc = iframe(s._repr_html_())["srcdoc"]
        validate_tape(embedded_tape(doc))

    def test_repr(self):
        self.assertEqual(repr(Scene("R").tex("x").wait(1)), "<lyranim.Scene 'R': 1 items, 1 block(s), 2 s>")


class Science(TestCase):
    def test_rk45_harmonic_accuracy(self):
        r = science.rk45(lambda t, y: [y[1], -y[0]], [1, 0], 2 * math.pi)
        self.assertAlmostEqual(r.states[-1][0], 1, places=6)
        self.assertAlmostEqual(r.at(math.pi)[0], -1, places=6)

    def test_rk45_backward(self):
        r = science.rk45(lambda t, y: [y[0]], [1], (0, -1))
        self.assertAlmostEqual(r.states[-1][0], math.exp(-1), places=7)

    def test_rk45_event_stops(self):
        r = science.rk45(lambda t, y: [y[1], -9.81], [10, 0], 5, event=lambda t, y: y[0])
        self.assertTrue(r.stopped)
        self.assertAlmostEqual(r.times[-1], math.sqrt(20 / 9.81), places=6)

    def test_rk45_rejects_nonfinite(self):
        with self.assertRaises(ValueError):
            science.rk45(lambda t, y: [math.inf], [1], 1)

    def test_rk45_sample_count(self):
        self.assertEqual(len(science.rk45(science.van_der_pol, [2, 0], 5).sample(20)), 21)

    def test_inverse_fifth_root_is_within_two_ulp_of_exact(self):
        from decimal import Decimal, localcontext

        from lyranim.science import _inverse_fifth_root

        xs = [5e-324, 2.2250738585072014e-308, 1e-12, 0.3, 1.0, 1.0000000000000002, 31.999999, 32.0, 7e5, 1.7976931348623157e308]
        xs += [math.ldexp(1 + i / 97, e) for i, e in enumerate(range(-1074, 1024, 7))]
        with localcontext() as ctx:
            ctx.prec = 60
            for x in xs:
                exact = float(Decimal(x) ** (Decimal(-1) / 5))
                self.assertLessEqual(abs(_inverse_fifth_root(x) - exact), 2 * math.ulp(exact), x)

    def test_chaotic_rk45_is_bit_identical_across_platforms(self):
        # The controller avoids libm pow, so this orbit (Lyapunov time ~1.1) is
        # reproduced to the last bit on glibc x86_64 and Apple arm64 alike.
        r = science.rk45(science.lorenz, [1, 1, 1], 40)
        self.assertEqual((r.accepted, r.rejected, r.evaluations), (2580, 159, 16435))
        self.assertEqual(
            [v.hex() for v in r.states[-1]],
            ["-0x1.356e8bd196a3ep+3", "-0x1.af971ee55be2fp+3", "0x1.6ec0eb85ab33cp+4"],
        )

        # Compare all accepted steps and 60 Hz interpolants with the TS and
        # browser tests. Network byte order makes the hash independent of native endianness.
        digest = hashlib.sha256()
        for time, state in zip(r.times, r.states):
            digest.update(struct.pack(">4d", time, *state))
        for i, state in enumerate(r.sample(2400)):
            self.assertEqual(state, r.at(i / 60))
            digest.update(struct.pack(">3d", *state))
        self.assertEqual(digest.hexdigest(), "4608c5e2a0244e6d79dd891425c8ebfad73089ad54771d1ad27d76b35418a538")

    def test_lattice_hexagonal(self):
        b = science.lattice_basis([3, 3, 5], [90, 90, 120])
        self.assertAlmostEqual(b[1][0], -1.5)
        self.assertAlmostEqual(math.hypot(*b[1]), 3)

    def test_impossible_lattice(self):
        with self.assertRaises(ValueError):
            science.lattice_basis([1, 1, 1], [10, 10, 170])

    def test_eigen2_rotation(self):
        a, b = science.eigen2([[0, -1], [1, 0]])
        self.assertAlmostEqual(a, 1j)
        self.assertAlmostEqual(b, -1j)

    def test_phase_field_shape(self):
        f = science.sample_phase_field(lambda p: (1, 0), [0, 1, 0, 1], 4, 2)
        self.assertEqual((len(f["vectors"]), len(f["vectors"][0])), (3, 5))


class Plotting(TestCase):
    def test_c2p_corners(self):
        ax = Axes((0, 10), (0, 5), at=(100, 50), size=(500, 250))
        self.assertEqual(ax.c2p(0, 0), [100, 300])
        self.assertEqual(ax.c2p(10, 5), [600, 50])
        self.assertEqual(ax.p2c(*ax.c2p(3, 2)), [3, 2])

    def test_nice_ticks(self):
        self.assertEqual(nice_ticks(-1, 1, 4), [-1, -0.5, 0, 0.5, 1])

    def test_graph_and_items_validate(self):
        ax = Axes((-math.pi, math.pi), (-1.2, 1.2))
        s = Scene().add(ax.items(x_label="x", y_label="\\sin x")).path(ax.graph(math.sin), color="cyan")
        s.validate()

    def test_graph_rejects_poles(self):
        with self.assertRaises(ValueError):
            Axes((-1, 1), (-1, 1)).graph(lambda x: 1 / x if x else math.inf, samples=2)

    def test_scene_plot_shortcut(self):
        self.assertEqual(len(items(Scene().plot(math.cos, (-3, 3), samples=30))[0]["points"]), 31)


class Package(TestCase):
    def test_version_matches_npm(self):
        root = Path(__file__).resolve().parents[2] / "package.json"
        self.assertEqual(lyranim.__version__, json.loads(root.read_text())["version"])

    def test_typed_marker(self):
        self.assertTrue((Path(lyranim.__file__).parent / "py.typed").exists())

    def test_public_names_resolve(self):
        for name in lyranim.__all__:
            self.assertTrue(hasattr(lyranim, name), name)
