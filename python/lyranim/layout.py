"""Deterministic similarity search and simulated text contrast."""

import math
import re

from ._num import total
from .geometry import _add, _sub, _scale, _norm, _dist, _place, _hits, _overlap
from .scene import _point, _number, _positive

__all__ = ["cvd_contrast", "solve_configuration"]


def cvd_contrast(foreground: str, background: str) -> dict:
    """Linear-sRGB Machado et al. (2009) matrices at severity 1, then WCAG luminance."""

    def light(color):
        if not re.fullmatch("#[a-fA-F0-9]{6}", color):
            raise ValueError("Expected #rrggbb")
        channels = [int(color[i : i + 2], 16) / 255 for i in (1, 3, 5)]
        return [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in channels]

    def ratio(matrix):
        def luminance(rgb):
            r, g, b = rgb
            a, c, d = [max(0, min(1, x * r + y * g + z * b)) for x, y, z in matrix]
            return 0.2126 * a + 0.7152 * c + 0.0722 * d

        x, y = luminance(first), luminance(second)
        return (max(x, y) + 0.05) / (min(x, y) + 0.05)

    first, second = light(foreground), light(background)
    return dict(
        deuteranopia=ratio(
            [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]]
        ),
        protanopia=ratio(
            [
                [0.152286, 1.052583, -0.204868],
                [0.114503, 0.786281, 0.099216],
                [-0.003882, -0.048116, 1.051998],
            ]
        ),
    )


def solve_configuration(
    frame,
    *,
    viewport=320,
    min_height=12,
    center=None,
    angles=(0, 0.25, -0.25, 0.5, -0.5, math.pi / 2),
    scales=(1, 0.85, 1.2, 0.65),
):
    """Fit labels to the 960 × 540 stage at a target CSS viewport width.

    Transform only the anchors and ink. Keep the fixed rectangles reserved
    and the labels upright. Any residual constraints are in violations.
    """
    labels, ink = frame["labels"], frame.get("ink", [])
    fixed = [
        (_number(b["x"]), _number(b["y"]), _positive(b["w"]), _positive(b["h"]))
        for b in frame.get("fixed", [])
    ]
    n = len(labels)
    if (
        not 0 < n <= 128
        or not 0 < len(angles) <= 128
        or not 0 < len(scales) <= 128
        or len(angles) * len(scales) * n * (n + len(ink) + len(fixed)) > 250000
    ):
        raise ValueError("Layout budget exceeded")
    pad = 960 / _positive(viewport)
    sized = []
    for label in labels:
        w, h = _positive(label["w"]), _positive(label["h"])
        k = max(1, _positive(min_height) * pad / h)
        gap = _number(label.get("gap", 9))
        if gap < 0:
            raise ValueError("Invalid gap")
        sized.append((_point(label["anchor"]), _positive(w * k + 2 * pad), _positive(h * k + 2 * pad), gap))
    origin = _scale([total(p[i] for p, *_ in sized) for i in (0, 1)], 1 / n)
    center = origin if center is None else _point(center)

    def clipped(x, y, w, h):
        return x < 0 or y < 0 or x + w > 960 or y + h > 540

    best = None
    for angle in angles:
        c, s = math.cos(_number(angle)), math.sin(angle)

        def rotate(p):
            x, y = p
            return [x * c - y * s, y * c + x * s]

        for z in scales:
            _positive(z)

            def transform(p):
                return _point(_add(center, _scale(rotate(_sub(_point(p), origin)), z)))

            edges = [dict(a=transform(b["a"]), b=transform(b["b"]), radius=_number(b["radius"])) for b in ink]
            anchors = [transform(p) for p, *_ in sized]
            obstacles = edges + [
                dict(a=p, b=p, radius=5) for p, label in zip(anchors, labels) if not label.get("preserve")
            ]
            inputs = []
            for a, (_, w, h, gap), label in zip(anchors, sized, labels):
                v = _sub(a, center)
                normal = (
                    rotate(_point(label["normal"]))
                    if "normal" in label
                    else v
                    if _norm(v) > 1e-9
                    else [0, -1]
                )
                inputs.append((a, w, h, normal, gap, label.get("preserve", False)))
            padded = _place(inputs, obstacles, fixed, 960, 540)
            violations = []
            for i, b in enumerate(obstacles):
                r = b["radius"]
                if r < 0:
                    raise ValueError("Invalid radius")
                if any(clipped(x - r, y - r, 2 * r, 2 * r) for x, y in [b["a"], b["b"]]):
                    violations.append(f"clip {i}")
                if any(_hits(q, b) for q in fixed):
                    violations.append(f"obstacle {i}")
            cost = 10 * (abs(angle) + abs(math.log(z)))
            boxes = []
            for i, box in enumerate(padded):
                x, y, w, h = box
                if (
                    clipped(*box)
                    or any(_hits(box, o) for o in obstacles)
                    or any(_overlap(box, b) for b in fixed)
                    or any(_overlap(box, b) for b in padded[:i])
                ):
                    violations.append(f"label {i}")
                cost += _dist(anchors[i], [x + w / 2, y + h / 2]) / n
                boxes.append(dict(x=x + pad, y=y + pad, w=w - 2 * pad, h=h - 2 * pad))
            cost = math.floor(cost * 1e6 + 0.5) / 1e6
            if best is None or (len(violations), cost) < (len(best["violations"]), best["cost"]):
                best = dict(
                    angle=angle,
                    scale=z,
                    anchors=anchors,
                    boxes=boxes,
                    ink=edges,
                    cost=cost,
                    violations=violations,
                )
    return best
