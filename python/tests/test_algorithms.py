"""Python-only authoring, validation and export for the Wave 9 primitives."""

import math
import re
import unittest
from copy import deepcopy
from xml.etree import ElementTree

import lyranim as l
from lyranim.export import _redraw_frame


def board(item):
    return dict(
        version=1,
        title="Steps",
        duration=item["timing"]["duration"],
        blocks=[dict(id="main", start=0, height=540, items=[item])],
    )


class LayoutTests(unittest.TestCase):
    def test_similarity(self):
        points = [[55, 125], [105, 480], [465, 296]]
        frame = dict(
            labels=[dict(anchor=p, w=15, h=23) for p in points],
            ink=[dict(a=points[i - 1], b=p, radius=1.5) for i, p in enumerate(points)],
            fixed=[dict(x=610, y=75, w=300, h=360)],
        )
        old = deepcopy(frame)
        sol = l.solve_configuration(frame, center=[327, 273])
        self.assertEqual(sol["violations"], [])
        self.assertEqual(frame, old)
        self.assertEqual(sol, l.layout.solve_configuration(frame, center=[327, 273]))
        for i, box in enumerate(sol["boxes"]):
            self.assertGreaterEqual(box["h"], 36)
            self.assertGreaterEqual(min(box["x"], box["y"]), 3)
            self.assertLessEqual(box["x"] + box["w"], 957)
            self.assertLessEqual(box["y"] + box["h"], 537)
            self.assertAlmostEqual(
                math.dist(sol["anchors"][i - 1], sol["anchors"][i]),
                sol["scale"] * math.dist(points[i - 1], points[i]),
                places=10,
            )

    def test_overconstrained(self):
        label = dict(anchor=[411, 203], w=32, h=36, preserve=True)
        self.assertEqual(
            l.solve_configuration(dict(labels=[label]))["boxes"], [dict(x=395, y=185, w=32, h=36)]
        )
        blocked = dict(labels=[{**label, "preserve": False}], fixed=[dict(x=0, y=0, w=960, h=540)])
        self.assertEqual(l.solve_configuration(blocked)["violations"], ["obstacle 0", "label 0"])
        for opts in (dict(viewport=0), dict(scales=[0]), dict(angles=[]), dict(angles=[math.nan])):
            with self.assertRaises(ValueError):
                l.solve_configuration(blocked, **opts)
        for labels in ([], [label] * 129, [{**label, "gap": -1}]):
            with self.assertRaises(ValueError):
                l.solve_configuration(dict(labels=labels))

    def test_cvd_ratios(self):
        ratios = l.cvd_contrast("#ff0000", "#070B14")
        self.assertAlmostEqual(ratios["protanopia"], 3.065603805253682, places=12)
        self.assertAlmostEqual(ratios["deuteranopia"], 6.172003246768029, places=12)
        self.assertLess(l.cvd_contrast("#DC0033", "#FAF8F3")["deuteranopia"], 4.5)
        self.assertEqual(set(l.cvd_contrast("#123456", "#123456").values()), {1})
        with self.assertRaises(ValueError):
            l.cvd_contrast("red", "#000000")


class LocusTests(unittest.TestCase):
    points = [(-1, 0), (0, 1), (1, 0)]

    def test_trace_and_export(self):
        demo = l.Locus(self.points, label="P", meter=dict(target=1, tolerance=0.1))
        self.assertTrue(l.is_valid_tape(demo))
        m = demo["blocks"][0]["items"][0]["model"]
        frame = l.models.constructive_frame(m, 1.5)
        self.assertEqual(frame, l.models.constructive_frame(m, 5, params=dict(u=0.25)))
        self.assertEqual(frame[-2]["at"], [405, 165])
        self.assertEqual(frame[-1]["color"], "coral")
        self.assertEqual(l.models.constructive_frame(m, 3)[-1]["color"], "emerald")
        self.assertIn("0.7071", l.to_tikz(demo, 1.5))
        poster = l.render_poster_svg(demo, time=1.5)
        self.assertIn("0.7071", poster)
        self.assertEqual(ElementTree.fromstring(poster).attrib["data-issues"], "0")
        demo["sliders"][0]["max"] = 10
        self.assertFalse(l.is_valid_tape(demo))

    def test_label_clears_sibling_guide(self):
        from lyranim.geometry import _hits

        demo = l.Locus(
            self.points,
            label="P",
            center=[286, 372],
            scale=197,
            meter=dict(target=1, tolerance=0.1, at=[714, 273]),
        )
        guide = [
            [round(286 - 197 * math.cos(i * math.pi / 32)), round(372 - 197 * math.sin(i * math.pi / 32))]
            for i in range(33)
        ]
        items = demo["blocks"][0]["items"]
        items.append(dict(kind="path", points=guide, width=1.8, dash="4 6"))
        before = deepcopy(demo)
        for t in (0, 1.5, 3, 3.66, 5, 6, 3.66):
            source = l.to_tikz(demo, t)
            node = next(line for line in source.splitlines() if r"\displaystyle P$" in line)
            left, top = map(float, re.search(r" at \(([\d.]+),([\d.]+)\)", node).groups())
            box = (left - 13.5, top - 17.55, 27, 35.1)
            for a, b in zip(guide, guide[1:]):
                self.assertFalse(_hits(box, dict(a=a, b=b, radius=0.9), 2), node)
        self.assertEqual(before, demo)
        items.reverse()
        self.assertIn(node, l.to_tikz(demo, 3.66))

    def test_equal_length_route_segments(self):
        from lyranim.export import _route_at

        route = [(0, 0), (0, 10), (10, 10), (10, 20)]
        self.assertEqual(_route_at(route, 0.5), [5, 10])
        self.assertEqual(_route_at(route, 1), [10, 20])
        self.assertEqual(_route_at(route, 0), [0, 0])

    def test_sampled_values(self):
        meter = dict(target=4, tolerance=1e-7, values=[3, 5, 6])
        spec = l.models.locus(self.points, meter=meter)
        meter["values"][1] = 40
        scene = l.Scene().slider("u").model(spec, duration=6, scale=120, slider="u")
        model = scene.to_dict()["blocks"][0]["items"][0]["model"]
        read = l.models.constructive_frame(model, 0, params=dict(u=0.25))[-1]
        self.assertEqual(read["value"], r"4.0000\quad |\Delta|\le 1\times10^{-7}")
        self.assertEqual(l.InvariantMeter(1.00001, target=1)["color"], "coral")
        self.assertEqual(l.InvariantMeter(-0.0, target=0)["value"], r"0.0000\quad |\Delta|\le 0.000001")
        self.assertEqual(l.InvariantMeter(0.03125, target=1)["value"][:6], "0.0313")
        self.assertEqual(l.InvariantMeter(1e21, target=1)["value"][:14], r"1\times10^{21}")

    def test_invalid(self):
        for patch in (
            dict(points=self.points[:1]),
            dict(points=self.points * 1400),
            dict(label=""),
            dict(meter=dict(target=1, values=[1, 2])),
            dict(meter=dict(target=1, tolerance=-1)),
            dict(meter=dict(target=1, at=[0, math.inf])),
            dict(meter=dict(target=None)),
        ):
            with self.assertRaises(ValueError):
                l.Locus(**{"points": self.points, **patch})
        with self.assertRaises(ValueError):
            l.InvariantMeter(1, target=1, tolerance=-1)


class SnapshotTests(unittest.TestCase):
    def test_table_and_seek(self):
        tables = [[[0, None]], [[0, 2]], [[0, None]]]
        track = l.DPTable(tables, interval=0.4)
        self.assertTrue(l.is_valid_tape(board(track)))
        self.assertEqual(
            [len(_redraw_frame(track, t)) for t in [0, 0.39, 0.4, 0.8, 1.2, 0.5]], [6, 6, 8, 7, 7, 8]
        )
        self.assertIn(r"$\displaystyle 2$", l.to_tikz(board(track), 0.52))
        self.assertNotIn(r"$\displaystyle 2$", l.to_tikz(board(track), 0.86))
        self.assertIn(">2</", l.render_poster_svg(board(track), time=0.6))
        self.assertFalse(l.is_valid_tape(board({**track, "discrete": 1})))
        for bad in ([], [[]], [[[]]], [[[1], [1, 2]]], [[[True]]], [[[math.inf]]]):
            with self.assertRaises(ValueError):
                l.DPTable(bad)
        for kw in (dict(interval=0), dict(start=-1), dict(cell=[10, 10]), dict(slider="***")):
            with self.assertRaises(ValueError):
                l.DPTable(tables, **kw)

    def test_editable_steps(self):
        item = dict(
            kind="redraw", id="grid", steps=dict(tables=[[[1]], [[2]], [[3]]], interval=1.25, slider="s")
        )
        doc = board(l.DPTable([[[1]]]))
        doc["blocks"][0]["items"][0] = item
        doc["duration"] = 3.75
        before = deepcopy(doc)
        normalized = l.validate_tape(doc)
        self.assertEqual(doc, before)
        rendered = normalized["blocks"][0]["items"][0]
        self.assertEqual(
            rendered, dict(l.DPTable([[[1]], [[2]], [[3]]], interval=1.25, slider="s"), id="grid")
        )
        self.assertEqual(_redraw_frame(rendered, 0, {"s": 0.5}), rendered["frames"][1])
        self.assertEqual(_redraw_frame(rendered, 2, {"s": 1.49}), rendered["frames"][1])
        self.assertEqual(l.Scene().add(rendered).time, 3.75)
        scene = l.Scene().add(item)
        self.assertEqual(scene.time, 3.75)
        self.assertEqual(scene.to_dict()["blocks"][0]["items"][0], rendered)
        item["steps"]["trees"] = []
        self.assertFalse(l.is_valid_tape(doc))

    def test_tree_identity(self):
        root = dict(id="a", at=[270, 144])
        old = [root, dict(id="b", parent="a", at=[454, 329])]
        new = [dict(id="b", at=[480, 122]), dict(root, label="A", parent="b")]
        self.assertEqual(
            l.diff_tree(old, new),
            dict(removed=[], added=[], moved=["b"], updated=["a"], reparented=["b", "a"]),
        )
        tree = l.TreeStepDiff([old, new, [root]])
        self.assertTrue(l.is_valid_tape(board(tree)))
        self.assertEqual(sum(p.get("closed", False) for p in tree["frames"][1]), 4)
        self.assertEqual(_redraw_frame(tree, 1.2), tree["frames"][1])
        self.assertIn(r"$\displaystyle A$", l.to_tikz(board(tree), 1.3))
        for nodes in (
            [root, root],
            old[1:],
            [root, dict(old[1], parent="b")],
            [root, dict(old[1], parent="c")],
        ):
            with self.assertRaises(ValueError):
                l.diff_tree(old, nodes)


if __name__ == "__main__":
    unittest.main()
