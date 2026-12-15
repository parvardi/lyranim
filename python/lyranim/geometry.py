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


# The public point, line and circle records match the TS construction data.
__all__ += [
    "circle",
    "line",
    "olympiad_triangle",
    "symmedian_point",
    "euler_line",
    "power",
    "radical_center",
    "circle_inversion",
    "cyclic_polygon",
    "project_to_circle",
    "drag_vertex",
]


def _add(a, b):
    return [a[0] + b[0], a[1] + b[1]]


def _sub(a, b):
    return [a[0] - b[0], a[1] - b[1]]


def _scale(a, s):
    return [a[0] * s, a[1] * s]


def _dot(a, b):
    return a[0] * b[0] + a[1] * b[1]


def _cross(a, b):
    return a[0] * b[1] - a[1] * b[0]


def _perp(a):
    return [-a[1], a[0]]


def _norm(v):
    # Scale before squaring, as in Math.hypot. Use multiplication instead
    # of libm pow and keep the sum in a fixed order.
    m = max(abs(v[0]), abs(v[1]))
    if not m:
        return 0.0
    x, y = v[0] / m, v[1] / m
    return math.sqrt(x * x + y * y) * m


def _dist(a, b):
    return _norm(_sub(a, b))


def circle(center, radius):
    if not (radius > 0 and len(center) == 2 and all(math.isfinite(x) for x in [*center, radius])):
        raise ValueError("Expected a circle with a positive radius")
    return dict(kind="circle", center=list(center), radius=radius)


def line(a, b):
    if not _dist(a, b):
        raise ValueError("Coincident points")
    return dict(kind="line", a=list(a), b=list(b))


def _foot(p, a, b):
    v = _sub(b, a)
    return _add(a, _scale(v, _dot(_sub(p, a), v) / _dot(v, v)))


def _circumcenter(a, b, c):
    u, v = _sub(b, a), _sub(c, a)
    det = 2 * _cross(u, v)
    if not det:
        raise ValueError("Collinear triangle")
    return _add(a, _scale(_sub(_scale(_perp(u), _dot(v, v)), _scale(_perp(v), _dot(u, u))), 1 / det))


def _weighted(a, b, c, x, y, z):
    return _scale(_add(_add(_scale(a, x), _scale(b, y)), _scale(c, z)), 1 / (x + y + z))


def symmedian_point(a, b, c):
    """The Lemoine point, in barycentrics proportional to squared side lengths."""
    if not _cross(_sub(b, a), _sub(c, a)):
        raise ValueError("Collinear triangle")
    x, y, z = _dist(b, c), _dist(c, a), _dist(a, b)
    return _weighted(a, b, c, x * x, y * y, z * z)


def olympiad_triangle(a, b, c):
    """Classical centres, three circles and the three altitude feet."""
    o = _circumcenter(a, b, c)
    h = _sub(_add(_add(a, b), c), _scale(o, 2))
    x, y, z = _dist(b, c), _dist(c, a), _dist(a, b)
    i = _weighted(a, b, c, x, y, z)
    n = _mix(o, h, 0.5)
    radius = _dist(o, a)
    return dict(
        A=list(a),
        B=list(b),
        C=list(c),
        O=o,
        G=_scale(_add(_add(a, b), c), 1 / 3),
        I=i,
        H=h,
        N=n,
        K=symmedian_point(a, b, c),
        circumcircle=circle(o, radius),
        incircle=circle(i, abs(_cross(_sub(b, a), _sub(c, a))) / (x + y + z)),
        ninePointCircle=circle(n, radius / 2),
        feet=[_foot(a, b, c), _foot(b, c, a), _foot(c, a, b)],
    )


def euler_line(a, b, c):
    """The line OH. The equilateral case has no unique Euler line."""
    t = olympiad_triangle(a, b, c)
    if _dist(t["O"], t["H"]) <= 1e-12 * max(_dist(a, b), _dist(b, c), _dist(c, a)):
        raise ValueError("Indeterminate Euler line")
    return line(t["O"], t["H"])


def power(p, k):
    v = _sub(p, k["center"])
    return _dot(v, v) - k["radius"] * k["radius"]


def _radical_axis(a, b):
    v = _sub(b["center"], a["center"])
    d = _norm(v)
    if not d:
        raise ValueError("Concentric circles")
    p = _add(a["center"], _scale(v, (1 + (a["radius"] * a["radius"] - b["radius"] * b["radius"]) / (d * d)) / 2))
    return line(p, _add(p, _perp(v)))


def _intersection(first, second):
    v, w = _sub(first["b"], first["a"]), _sub(second["b"], second["a"])
    d = _cross(v, w)
    if abs(d) <= 4 * 2**-52 * _norm(v) * _norm(w):
        raise ValueError("Parallel lines")
    return _add(first["a"], _scale(v, _cross(_sub(second["a"], first["a"]), w) / d))


def radical_center(p, q, r):
    return _intersection(_radical_axis(p, q), _radical_axis(q, r))


def circle_inversion(x, k):
    """Invert a point, circle or line about k. The pole has no finite image."""
    o, r = k["center"], k["radius"]
    if isinstance(x, (list, tuple)):
        v = _sub(x, o)
        if not _norm(v):
            raise ValueError("Inversion pole")
        return _add(o, _scale(v, r * r / _dot(v, v)))
    if x["kind"] == "circle":
        v, s = _sub(x["center"], o), x["radius"]
        d = _dot(v, v) - s * s
        if abs(d) < 1e-10 * s * s:
            p = _add(o, _scale(v, r * r / (2 * _dot(v, v))))
            return line(p, _add(p, _perp(v)))
        return circle(_add(o, _scale(v, r * r / d)), abs(s * (r * r / d)))
    a, b = x["a"], x["b"]
    axis = line(a, b)
    foot = _foot(o, a, b)
    if _dist(foot, o) <= 1e-12 * max(r, _norm(a), _norm(b)):
        return axis
    far = circle_inversion(foot, k)
    return circle(_scale(_add(o, far), 0.5), _dist(o, far) / 2)


def cyclic_polygon(k, angles):
    return [_add(k["center"], _scale([math.cos(t), math.sin(t)], k["radius"])) for t in angles]


def project_to_circle(p, k):
    v = _sub(p, k["center"])
    d = _norm(v)
    return _add(k["center"], _scale(_scale(v, 1 / d) if d else [1, 0], k["radius"]))


def drag_vertex(vertices, index, to, invariant="convex", k=None, gap=0.02):
    """Project into a neighbouring arc or reject non-convex moves."""
    from ._num import total

    v = [list(p) for p in vertices]
    n = len(v)
    if n < 3 or type(index) is not int or not 0 <= index < n or invariant not in ("cyclic", "convex"):
        raise ValueError("Expected a polygon vertex")
    area = total(_cross(p, v[(j + 1) % n]) for j, p in enumerate(v))
    if not area:
        raise ValueError("Degenerate polygon")
    sign = 1 if area > 0 else -1
    if invariant == "cyclic":
        if k is None:
            rest = v if n == 3 else v[:index] + v[index + 1 :]
            o = _circumcenter(*rest[:3])
            k = circle(o, _dist(o, rest[0]))
        o = k["center"]

        def angle(p):
            return math.atan2(p[1] - o[1], p[0] - o[0])

        prev = angle(v[index - 1])
        span = (sign * (angle(v[(index + 1) % n]) - prev)) % math.tau
        u = (sign * (angle(to) - prev)) % math.tau
        if u > span:
            u = span if u - span < math.tau - u else 0
        u = max(min(gap, span / 2), min(u, max(span - gap, span / 2)))
        v[index] = cyclic_polygon(k, [prev + sign * u])[0]
    else:
        size = max(_dist(p, v[0]) for p in v)
        v[index] = list(to)
        for j, p in enumerate(v):
            if sign * _cross(_sub(p, v[j - 1]), _sub(v[(j + 1) % n], p)) <= 1e-9 * size * size:
                return [list(p) for p in vertices]
    return v


def _overlap(a, b, pad=0):
    x, y, w, h = a
    u, v, r, s = b
    return x - pad < u + r and u < x + w + pad and y - pad < v + s and v < y + h + pad


def _hits(box, ink, pad=0):
    a, b = ink["a"], ink["b"]
    r = ink["radius"] + pad
    low, high = 0.0, 1.0
    for i in (0, 1):
        d = b[i] - a[i]
        x = box[i] - r - a[i]
        y = x + box[i + 2] + 2 * r
        if not d:
            if x > 0 or y < 0:
                return False
        else:
            low = max(low, (y if d < 0 else x) / d)
            high = min(high, (x if d < 0 else y) / d)
            if low > high:
                return False
    return True


def _place(labels, ink, fixed, width, height):
    choices = []
    for p, w, h, normal, gap, preserve in labels:
        base = math.atan2(normal[1], normal[0])
        candidates = []
        if preserve:
            b = (p[0] - w / 2, p[1] - h / 2, w, h)
            if (
                b[0] >= 2
                and b[1] >= 2
                and b[0] + w <= width - 2
                and b[1] + h <= height - 2
                and not any(_hits(b, v, 2) for v in ink)
                and not any(_overlap(b, v, 2) for v in fixed)
            ):
                candidates.append((-1, b))
        for radius in (0, 7, 16, 28, 44, 66, 92):
            for i in range(24):
                t = base + math.tau * i / 24
                dx, dy = math.cos(t), math.sin(t)
                length = (
                    gap + radius + min(w / (2 * abs(dx)) if dx else math.inf, h / (2 * abs(dy)) if dy else math.inf)
                )
                box = (p[0] + dx * length - w / 2, p[1] + dy * length - h / 2, w, h)
                if box[0] < 4 or box[1] < 4 or box[0] + w > width - 4 or box[1] + h > height - 4:
                    continue
                cost = radius + 14 * (1 - math.cos(t - base))
                candidates.append((cost, box))
        choices.append(sorted(candidates, key=lambda c: c[0]) or [(1e6, (p[0] - w / 2, p[1] - h / 2, w, h))])
    result = [None] * len(labels)
    extra = {}
    for step in range(8):
        changed = False
        indices = range(len(labels))
        for i in reversed(indices) if step % 2 else indices:
            best, choice = math.inf, None
            for cost, box in choices[i]:
                if cost >= best:
                    break
                if box not in extra:
                    hit = any(_overlap(box, b, 3) for b in fixed) or any(_hits(box, s, 3) for s in ink)
                    extra[box] = (10000 if hit else 0) + 0.35 * sum(_hits(box, s, 7) for s in ink)
                energy = (
                    cost
                    + extra[box]
                    + 1000 * sum(1 for j, b in enumerate(result) if b and j != i and _overlap(box, b, 5))
                )
                if energy < best:
                    best, choice = energy, box
            if result[i] != choice:
                changed = True
                result[i] = choice
        if not changed:
            break
    return result


def olympiad_labels(points, ink=(), *, size=(20, 26), dot=6, width=960, height=540):
    """Screen-space label boxes. Supply barriers as {a, b, radius} records."""
    from ._num import total

    mid = [total(p[i] for p in points.values()) / max(1, len(points)) for i in (0, 1)]
    markers = [dict(a=p, b=p, radius=dot) for p in points.values()]
    labels = []
    for name, p in points.items():
        away = _sub(p, mid)
        direction = _scale(away, 1 / _norm(away)) if _norm(away) > 1e-9 else [0, -1]
        labels.append((p, size[0] * max(1, len(name) * 0.7), size[1], direction, dot + 4, False))
    boxes = _place(labels, [*ink, *markers], [], width, height)
    return {name: dict(zip(("x", "y", "w", "h"), b)) for name, b in zip(points, boxes)}


__all__.append("olympiad_labels")
