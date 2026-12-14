"""Planar helpers shared by builders, the TikZ exporter and the Manim reader.

``flatten_cubics`` mirrors ``src/geometry/arc-length.ts`` (adaptive
subdivision at 0.12 px flatness), so cubic paths built in Python carry the
same polyline the browser would derive.
"""

from __future__ import annotations

import math
from typing import List, Sequence, Tuple

__all__ = ["flatten_cubics", "split_cubic", "cubic_path", "arc_points", "bbox"]

XY = List[float]
Cubic = Sequence[Sequence[float]]


def _mix(a, b, u):
    return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]


def split_cubic(p: Cubic, u: float = 0.5) -> Tuple[List[XY], List[XY]]:
    a, b, c, d = p
    e, f, g = _mix(a, b, u), _mix(b, c, u), _mix(c, d, u)
    h, i = _mix(e, f, u), _mix(f, g, u)
    j = _mix(h, i, u)
    return [list(a), e, h, j], [j, i, g, list(d)]


def flatten_cubics(chain: Sequence[Cubic], tolerance: float = 0.12) -> List[XY]:
    if not (tolerance > 0 and math.isfinite(tolerance)):
        raise ValueError("Invalid flatness")
    out: List[XY] = []

    def visit(p: Cubic, depth: int) -> None:
        a, b, c, d = p
        x, y = d[0] - a[0], d[1] - a[1]

        def flat(q) -> bool:
            t = ((q[0] - a[0]) * x + (q[1] - a[1]) * y) / ((x * x + y * y) or 1)
            t = min(max(t, 0.0), 1.0)
            return math.hypot(q[0] - a[0] - x * t, q[1] - a[1] - y * t) <= tolerance

        if flat(b) and flat(c):
            if len(out) >= 200000:
                raise ValueError("Curve budget exceeded")
            out.append(list(d))
        else:
            if depth >= 24:
                raise ValueError("Unresolved cubic")
            left, right = split_cubic(p)
            visit(left, depth + 1)
            visit(right, depth + 1)

    for p in chain:
        if not out:
            out.append(list(p[0]))
        visit(p, 0)
    return out


def cubic_path(chain: Sequence[Cubic]) -> dict:
    """A path dict holding both the cubics and their flattened polyline."""
    cubics = [[list(q) for q in c] for c in chain]
    return {"kind": "path", "points": flatten_cubics(cubics), "cubics": cubics}


def arc_points(center: Sequence[float], r: float, a: float = 0.0, b: float = 2 * math.pi, steps: int = 128) -> List[XY]:
    """Polyline samples on a circle arc in logical pixels (y down)."""
    return [
        [center[0] + r * math.cos(a + (b - a) * i / steps), center[1] + r * math.sin(a + (b - a) * i / steps)]
        for i in range(steps + 1)
    ]


def bbox(points: Sequence[Sequence[float]]) -> Tuple[float, float, float, float]:
    xs = [p[0] for p in points]
    ys = [p[1] for p in points]
    return min(xs), min(ys), max(xs), max(ys)
