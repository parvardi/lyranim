"""Builders for ``kind: "model"`` specifications.

Each function returns a plain dictionary in the shape of one branch of the
TypeScript ``Model`` union (``src/models.ts``). Pass it to
:meth:`lyranim.Scene.model`, which adds ``center``, ``scale`` and ``timing``
and checks the complete item with :func:`lyranim.validate.validate_tape`.

Model units are mathematical: ``scale`` logical pixels per unit, y up. The
browser expands models into primitives on every frame, including depth-sorted
3D occlusion for spheres, meshes and crystals, so these specs stay small.
"""

from __future__ import annotations

import math
from typing import Any, Callable, Dict, Iterable, List, Optional, Sequence, Union

from .science import ODE_SYSTEMS, sample_phase_field
from ._num import total

__all__ = [
    "camera",
    "sphere",
    "honeycomb",
    "stereographic",
    "tusi",
    "mesh",
    "face",
    "surface",
    "ode",
    "phase_portrait",
    "crystal",
    "molecule",
    "linear",
    "phasors",
    "conformal",
    "sums",
    "fourier",
    "triangle",
    "olympiad",
    "constructive_frame",
    "Locus",
    "InvariantMeter",
    "locus",
    "inequality",
    "lattice",
    "walk",
    "tikz",
]

Spec = Dict[str, Any]


def _opt(spec: Spec, **values: Any) -> Spec:
    spec.update({k: v for k, v in values.items() if v is not None})
    return spec


def _xy(p: Sequence[float]) -> List[float]:
    if len(p) != 2 or not all(type(x) in (int, float) and math.isfinite(x) for x in p):
        raise ValueError("Expected a pair of finite coordinates")
    return [p[0], p[1]]


def _xyz(p: Sequence[float]) -> List[float]:
    if len(p) != 3 or not all(type(x) in (int, float) and math.isfinite(x) for x in p):
        raise ValueError("Expected three finite coordinates")
    return [p[0], p[1], p[2]]


def camera(
    phi: Optional[float] = None,
    theta: Optional[float] = None,
    gamma: Optional[float] = None,
    focal: Optional[float] = None,
    projection: Optional[str] = None,
) -> Spec:
    """A partial 3D camera in radians. ``projection`` is perspective or orthographic."""
    if projection not in (None, "perspective", "orthographic"):
        raise ValueError("Unknown projection")
    if focal is not None and not focal > 0:
        raise ValueError("Focal length must be positive")
    return _opt({}, phi=phi, theta=theta, gamma=gamma, focal=focal, projection=projection)


def sphere(
    vertices: Sequence[Sequence[float]],
    construction: str = "medians",
    *,
    camera: Optional[Spec] = None,
    end: Optional[Spec] = None,
) -> Spec:
    """A spherical triangle with great-circle medians, polar triangle or lunes.

    The browser clips back-facing arcs with the sphere's horizon, so hidden
    geodesics render dashed behind the surface.
    """
    if construction not in ("medians", "polar", "lunes", "triangle"):
        raise ValueError("Unknown spherical construction")
    v = [_xyz(p) for p in vertices]
    if len(v) != 3:
        raise ValueError("A spherical triangle has three vertices")
    return _opt({"type": "sphere", "vertices": v, "construction": construction}, camera=camera, end=end)


def honeycomb(
    p: int, q: int, *, layers: int = 2, target: Optional[Sequence[float]] = None, rotation: Optional[float] = None
) -> Spec:
    """A hyperbolic {p, q} tiling of the Poincaré disk; needs (p-2)(q-2) > 4."""
    if type(p) is not int or type(q) is not int or (p - 2) * (q - 2) <= 4:
        raise ValueError("A hyperbolic tiling needs (p-2)(q-2) > 4")
    if target is not None and math.hypot(*target) >= 1:
        raise ValueError("Target must lie inside the unit disk")
    return _opt(
        {"type": "honeycomb", "p": p, "q": q, "layers": layers},
        target=None if target is None else _xy(target),
        rotation=rotation,
    )


def stereographic(
    point: Optional[Sequence[float]] = None,
    *,
    turns: Optional[float] = None,
    camera: Optional[Spec] = None,
    end: Optional[Spec] = None,
) -> Spec:
    return _opt(
        {"type": "stereographic"},
        point=None if point is None else _xy(point),
        turns=turns,
        camera=camera,
        end=end,
    )


def tusi(*, spatial: Optional[bool] = None, turns: Optional[float] = None, camera=None, end=None) -> Spec:
    return _opt({"type": "tusi"}, spatial=spatial, turns=turns, camera=camera, end=end)


def face(vertices: Sequence[Sequence[float]], color: str, wire: Optional[str] = None) -> Spec:
    """One planar polygon of a user mesh. Colors are ``#RRGGBB``."""
    return _opt({"vertices": [_xyz(p) for p in vertices], "color": color}, wire=wire)


def mesh(
    shape: Union[str, Sequence[Spec]],
    *,
    camera: Optional[Spec] = None,
    end: Optional[Spec] = None,
    flux: Optional[bool] = None,
    tangent: Optional[bool] = None,
) -> Spec:
    """A depth-sorted 3D surface: a built-in name or a list of :func:`face` dicts."""
    if isinstance(shape, str):
        if shape not in ("torus", "saddle", "wave", "crystal"):
            raise ValueError("Unknown surface")
        value: Any = shape
    else:
        value = [dict(f) for f in shape]
        if not value:
            raise ValueError("A mesh needs faces")
    return _opt({"type": "mesh", "shape": value}, camera=camera, end=end, flux=flux, tangent=tangent)


def surface(
    fn: Callable[[float, float], float],
    u_range: Sequence[float] = (-1, 1),
    v_range: Sequence[float] = (-1, 1),
    *,
    resolution: int = 16,
    colors: Sequence[str] = ("#1F6F8B", "#56EDB3"),
    wire: Optional[str] = "#0B1A2A",
) -> List[Spec]:
    """Sample z = fn(x, y) into quads for :func:`mesh`, shaded low to high.

    The callable runs here in Python; only the resulting faces reach the tape.
    """
    if type(resolution) is not int or not 1 <= resolution <= 200:
        raise ValueError("Resolution must be 1 to 200")
    (u0, u1), (v0, v1) = u_range, v_range
    grid = [
        [
            (u0 + (u1 - u0) * i / resolution, v0 + (v1 - v0) * j / resolution)
            for i in range(resolution + 1)
        ]
        for j in range(resolution + 1)
    ]
    z = [[float(fn(x, y)) for x, y in row] for row in grid]
    lo = min(map(min, z))
    hi = max(map(max, z))
    a, b = (_rgb(c) for c in colors)
    faces = []
    for j in range(resolution):
        for i in range(resolution):
            quad = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
            pts = [[*grid[q][p], z[q][p]] for p, q in quad]
            mean = total(p[2] for p in pts) / 4
            k = 0.5 if hi == lo else (mean - lo) / (hi - lo)
            faces.append(face(pts, _hex([x + (y - x) * k for x, y in zip(a, b)]), wire))
    return faces


def _rgb(h: str) -> List[int]:
    return [int(h[i : i + 2], 16) for i in (1, 3, 5)]


def _hex(c: Iterable[float]) -> str:
    return "#" + "".join(f"{max(0, min(255, round(x))):02X}" for x in c)


def ode(
    system: Union[str, Spec],
    initial: Sequence[float],
    horizon: float,
    *,
    parameters: Optional[Sequence[float]] = None,
    samples: Optional[int] = None,
    handle: Optional[str] = None,
    origin: Optional[Sequence[float]] = None,
    bounds: Optional[Sequence[float]] = None,
    color: Optional[Any] = None,
    guide: Optional[bool] = None,
) -> Spec:
    """A phase portrait integrated in the browser by RK45.

    ``system`` is ``"lorenz"``, ``"pendulum"``, ``"lotkaVolterra"``,
    ``"vanDerPol"`` or a baked field from :func:`phase_portrait`. Name a
    ``handle`` to make the initial condition draggable.
    """
    if isinstance(system, str) and system not in ODE_SYSTEMS:
        raise ValueError(f"Unknown system {system!r}")
    dim = 3 if system == "lorenz" else 2
    if len(initial) != dim:
        raise ValueError(f"Expected {dim} initial values")
    if not horizon > 0:
        raise ValueError("Horizon must be positive")
    return _opt(
        {"type": "ode", "system": system, "initial": list(initial), "horizon": horizon},
        parameters=None if parameters is None else list(parameters),
        samples=samples,
        handle=handle,
        origin=None if origin is None else _xy(origin),
        bounds=None if bounds is None else list(bounds),
        color=color,
        guide=guide,
    )


def phase_portrait(
    fn: Callable[[Sequence[float]], Sequence[float]],
    bounds: Sequence[float],
    initial: Sequence[float],
    horizon: float,
    *,
    resolution: int = 24,
    **options: Any,
) -> Spec:
    """Bake a custom planar field and wrap it in an :func:`ode` spec."""
    field = sample_phase_field(fn, bounds, resolution)
    return ode(field, initial, horizon, **options)


def crystal(structure: Spec, *, cell: Optional[bool] = None, plane=None, level=None, **options: Any) -> Spec:
    """A rotatable unit cell with occluded ball-and-stick atoms."""
    if "basis" not in structure:
        raise ValueError("A crystal needs a lattice basis")
    return _opt({"type": "crystal", "structure": structure}, cell=cell, plane=plane, level=level, **options)


def molecule(structure: Spec, **options: Any) -> Spec:
    return _opt({"type": "molecule", "structure": structure}, **options)


def linear(
    matrix: Sequence[Sequence[float]], *, warp: Optional[float] = None, domain: Optional[Sequence[float]] = None
) -> Spec:
    """Animate the plane under a row-major 2x2 matrix (optionally a nonlinear warp)."""
    rows = [_xy(r) for r in matrix]
    if len(rows) != 2:
        raise ValueError("Expected 2 by 2 matrix")
    return _opt({"type": "linear", "matrix": rows}, warp=warp, domain=None if domain is None else list(domain))


def phasors(
    sigma: float,
    n: int,
    *,
    alternating: Optional[bool] = None,
    trail: Optional[bool] = None,
    readout: Optional[Sequence[float]] = None,
) -> Spec:
    """Head-to-tail Dirichlet phasors n^(-s) for s = sigma + i t, t driven by time.

    ``alternating=True`` draws the eta function. The animation is an
    illustration of partial sums, not a verification of any zero.
    """
    if type(n) is not int or not 0 < n <= 4096:
        raise ValueError("Use 1 to 4096 terms")
    return _opt(
        {"type": "phasors", "sigma": sigma, "n": n},
        alternating=alternating,
        trail=trail,
        readout=None if readout is None else _xy(readout),
    )


def conformal(
    map: str, domain: Sequence[float], *, divisions: Optional[int] = None, output: Optional[Sequence[float]] = None
) -> Spec:
    if map not in ("square", "reciprocal", "exp", "log"):
        raise ValueError("Unknown conformal map")
    return _opt(
        {"type": "conformal", "map": map, "domain": list(domain)},
        divisions=divisions,
        output=None if output is None else list(output),
    )


def sums(
    curve: str,
    domain: Sequence[float],
    method: str = "midpoint",
    *,
    stretch: Optional[float] = None,
    readout: Optional[Sequence[float]] = None,
) -> Spec:
    """Riemann sums refining under the time or slider value."""
    return _opt(
        {"type": "sums", "curve": curve, "domain": _xy(domain), "method": method},
        stretch=stretch,
        readout=None if readout is None else _xy(readout),
    )


def fourier(
    contours: Sequence[Sequence[Sequence[float]]],
    harmonics: int,
    *,
    samples: Optional[int] = None,
    circles: Optional[int] = None,
    guide: Optional[bool] = None,
    color: Optional[Any] = None,
) -> Spec:
    """Epicycles tracing closed contours in model units."""
    return _opt(
        {"type": "fourier", "contours": [[_xy(p) for p in c] for c in contours], "harmonics": harmonics},
        samples=samples,
        circles=circles,
        guide=guide,
        color=color,
    )


def triangle(
    vertices: Sequence[Sequence[float]],
    *,
    draggable: bool = True,
    handles: Sequence[str] = ("A", "B", "C"),
    staged: Optional[bool] = None,
    bounds: Optional[Sequence[float]] = None,
) -> Spec:
    """Euler line and nine-point circle over draggable vertices (logical pixels)."""
    v = [_xy(p) for p in vertices]
    if len(v) != 3 or len(set(handles)) != 3:
        raise ValueError("Expected three vertices with distinct handles")
    return _opt(
        {"type": "triangle", "vertices": v, "draggable": bool(draggable), "handles": list(handles)},
        staged=staged,
        bounds=None if bounds is None else list(bounds),
    )


def walk(
    points: Sequence[Sequence[float]],
    *,
    rim: Optional[bool] = None,
    closed: Optional[bool] = None,
    color: Optional[Any] = None,
    trail: Optional[bool] = None,
) -> Spec:
    """A point travelling along a polyline in model units (e.g. a sampled orbit)."""
    pts = [_xy(p) for p in points]
    if not pts:
        raise ValueError("A walk needs points")
    return _opt({"type": "walk", "points": pts}, rim=rim, closed=closed, color=color, trail=trail)


def tikz(
    source: str,
    *,
    draggable: Optional[bool] = None,
    animate: Optional[bool] = None,
    defaults: Optional[Dict[str, float]] = None,
) -> Spec:
    """An embedded TikZ picture compiled by the browser's bounded reader."""
    if not isinstance(source, str) or not source.strip() or len(source) > 250000:
        raise ValueError("Invalid TikZ source")
    return _opt({"type": "tikz", "source": source}, draggable=draggable, animate=animate, defaults=defaults)


def olympiad(construction: str = "euler", *, handle: Optional[str] = None) -> Spec:
    """Live geometry. A named cyclic or convex handle controls the vertex A."""
    from .validate import _valid_id

    if construction not in ("euler", "symmedian", "radical", "inversion", "cyclic", "convex") or (
        handle is not None and (construction not in ("cyclic", "convex") or not _valid_id(handle))
    ):
        raise ValueError("Invalid construction")
    return _opt({"type": "olympiad", "construction": construction}, handle=handle)


def inequality(samples: Sequence[Sequence[float]]) -> Spec:
    """Ordered (x, lower, upper) knots. The gap is piecewise linear."""
    rows = [_xyz(p) for p in samples]
    if not 2 <= len(rows) <= 4096 or any(lo > hi or (i and x <= rows[i - 1][0]) for i, (x, lo, hi) in enumerate(rows)):
        raise ValueError("Invalid envelope")
    return {"type": "inequality", "samples": rows}


def lattice(modulus: int) -> Spec:
    """Hasse diagram of divisors, highlighting divisors of the current residue."""
    if type(modulus) is not int or not 2 <= modulus <= 120:
        raise ValueError("Invalid modulus")
    return {"type": "lattice", "modulus": modulus}


def locus(points, *, meter=None, label=None):
    """A piecewise linear locus. Without values the meter uses distance to the origin."""
    from copy import deepcopy
    from .validate import _model

    spec = _opt(dict(type="locus", points=[_xy(p) for p in points]), meter=deepcopy(meter), label=label)
    _model(dict(spec, center=[0, 0], scale=1, timing=dict(start=0, duration=1)), "locus")
    return spec


def Locus(points, *, meter=None, label=None, center=(480, 240), scale=150, duration=6, title="Locus"):
    """Return the complete slider-enabled tape for an inline locus."""
    from .validate import validate_tape

    spec = locus(points, meter=meter, label=label)
    spec.update(
        center=_xy(center), scale=scale, slider="u", timing=dict(start=0, duration=duration, ease="linear")
    )
    return validate_tape(
        dict(
            version=1,
            title=title,
            duration=duration,
            sliders=[dict(name="u", min=0, max=1, step=0.01, value=0)],
            blocks=[dict(id="locus", height=540, start=0, items=[dict(kind="model", model=spec)])],
        )
    )


def InvariantMeter(value, *, target, tolerance=1e-6, at=(480, 490)):
    """Compare the unrounded value to its target. Display four decimal places."""
    import re
    from ._manim import _decimal
    from ._num import numeric_text
    from .scene import _number

    def number(text):
        return re.sub(r"e\+?(-?\d+)$", r"\\times10^{\1}", text)

    if _number(tolerance) < 0:
        raise ValueError("Invalid tolerance")
    ok = abs(_number(value) - _number(target)) <= tolerance
    digits = _decimal(value, 4) if abs(value) < 1e21 else numeric_text(value)
    formula = number(digits) + r"\quad |\Delta|" + (r"\le " if ok else ">") + number(numeric_text(tolerance))
    return dict(kind="tex", value=formula, at=_xy(at), size=30, color="emerald" if ok else "coral")


def constructive_frame(m: Spec, t: float, *, params=None, points=None) -> List[Spec]:
    """Expand a constructive model at an absolute time in seconds."""
    from . import geometry as g
    from .export import _progress, _clamp
    from .validate import _model

    _model(m, "model")
    center, scale = m["center"], m["scale"]
    start, end = m.get("range", (0, 1))
    value = (params or {}).get(m.get("slider"), start + (end - start) * _progress(t, m["timing"]))
    u = _clamp(value)
    out = []

    def xy(x, y):
        return [center[0] + scale * x, center[1] - scale * y]

    def path(ps, color, width, **opts):
        return dict(kind="path", points=ps, color=color, width=width, **opts)

    def dot(p, color, **opts):
        return dict(kind="dot", at=p, color=color, **opts)

    if m["type"] == "locus":
        v = m["points"]
        k = u * (len(v) - 1)
        i = min(len(v) - 2, math.floor(k))
        p = g._mix(v[i], v[i + 1], k - i)
        tip = xy(*p)
        trail = [xy(*q) for q in v[: i + 1]]
        if k > i:
            trail.append(tip)
        out = [path([xy(*q) for q in v], "muted", 2, dash="5 7")]
        meter = m.get("meter")
        if meter and "values" not in meter:
            out.append(path([center, tip], "amber", 2, dash="8 5"))
        if m.get("label"):
            out.append(
                dict(
                    kind="tex",
                    value=m["label"],
                    at=tip,
                    size=27,
                    gap=14,
                    prefer="auto",
                    color="amber",
                    normal=g._sub(tip, center),
                )
            )
        if len(trail) > 1:
            out.append(path(trail, "cyan", 4))
        props = dict(id=m["slider"], draggable=True, constrained=True) if m.get("slider") else {}
        out.append(dot(tip, "amber", radius=9, **props))
        if meter:
            opts = {k: meter[k] for k in ("target", "tolerance", "at") if k in meter}
            vals = meter.get("values")
            value = vals[i] + (vals[i + 1] - vals[i]) * (k - i) if vals else g._norm(p)
            out.append(InvariantMeter(value, **opts))
        return out

    if m["type"] == "inequality":
        v = m["samples"]
        low, high = [xy(x, y) for x, y, _ in v], [xy(x, z) for x, _, z in v]
        x = v[0][0] + (v[-1][0] - v[0][0]) * u
        i = 1
        while i < len(v) - 1 and v[i][0] < x:
            i += 1
        k = (x - v[i - 1][0]) / (v[i][0] - v[i - 1][0])
        a, b = g._mix(low[i - 1], low[i], k), g._mix(high[i - 1], high[i], k)
        return [
            dict(kind="path", points=low + high[::-1], closed=True, width=0, fill="emerald", fillOpacity=0.16),
            path(low, "cyan", 3, dash="9 5"),
            path(high, "amber", 3),
            path([a, b], "emerald", 4),
            dot(a, "cyan"),
            dot(b, "amber"),
        ]

    if m["type"] == "lattice":
        n = int(m["modulus"])
        r = math.floor((n - 1) * u + 0.5)
        ds = [d for d in range(1, n + 1) if n % d == 0]
        levels, rank = {}, {}
        for d in ds:
            h = max((rank[q] for q in ds if q < d and d % q == 0), default=-1) + 1
            rank[d] = h
            levels.setdefault(h, []).append(d)

        def pos(d):
            row = levels[rank[d]]
            return xy(2 * row.index(d) - len(row) + 1, rank[d] - (len(levels) - 1) / 2)

        for d in ds:
            a, color = pos(d), "muted" if r % d else "amber"
            for q in levels.get(rank[d] - 1, []):
                if d % q == 0:
                    b = pos(q)
                    v = g._scale(g._scale(g._sub(b, a), 1 / g._dist(b, a)), 21)
                    out.append(path([g._add(a, v), g._sub(b, v)], color, 1.5 if r % d else 3))
            out.append(dict(kind="tex", value=str(d), at=a, size=23, color=color))
        out.append(
            dict(
                kind="tex",
                value=f"\\gcd({n},{r})={math.gcd(n, r)}",
                at=xy(0, (len(levels) - 1) / 2 + 0.9),
                size=24,
                color="cyan",
            )
        )
        return out

    if m["type"] != "olympiad":
        raise ValueError("Expected a constructive model")
    mode, handle = m["construction"], m.get("handle")

    def marker(p, name, color="cyan", drag=False):
        attrs = dict(id=handle, draggable=True, constrained=True) if drag and handle else {}
        out.extend(
            [
                dot(p, color, radius=8 if drag else 5, **attrs),
                dict(
                    kind="tex", value=name, at=p, size=20, prefer="auto", normal=g._sub(p, center), color=color, gap=12
                ),
            ]
        )

    def ring(c, color):
        out.append(path(g.cyclic_polygon(c, [math.tau * (i / 151) for i in range(152)]), color, 2, closed=True))

    def guide(p, q, color="muted"):
        out.append(path([p, q], color, 2, dash="6 5"))

    if mode in ("cyclic", "convex"):
        disk = g.circle(center, scale)
        v = g.cyclic_polygon(disk, [-1.9 + 0.9 * u, 0.07, 1.22, 2.82])
        if handle and handle in (points or {}):
            v = g.drag_vertex(v, 0, points[handle], mode, disk, 0.28)
        if mode == "cyclic":
            ring(disk, "muted")
        out.append(path(v, "cyan", 3, closed=True))
        guide(v[0], v[2], "amber")
        guide(v[1], v[3], "amber")
        for i, p in enumerate(v):
            marker(p, "ABCD"[i], drag=i == 0)
    elif mode == "radical":
        circles = [
            g.circle(xy(-0.45, -0.25), scale * (0.47 + 0.21 * u)),
            g.circle(xy(0.45, -0.25), scale * 0.58),
            g.circle(xy(0, 0.42), scale * 0.52),
        ]
        p = g.radical_center(*circles)
        for i, q in enumerate(circles):
            ring(q, ["cyan", "violet", "emerald"][i])
            axis = g._radical_axis(q, circles[(i + 1) % 3])
            v = g._sub(axis["b"], axis["a"])
            v = g._scale(g._scale(v, 1 / g._norm(v)), scale * 0.79)
            guide(g._sub(p, v), g._add(p, v))
        marker(p, "R", "amber")
    elif mode == "inversion":
        disk, p = g.circle(center, scale * 0.72), xy(0.43 + 0.69 * u, 0.26)
        q = g.circle_inversion(p, disk)
        ring(disk, "cyan")
        guide(center, p if g._dist(center, p) > g._dist(center, q) else q)
        marker(center, "O", "muted")
        marker(p, "P", "amber")
        marker(q, "P'", "emerald")
    else:
        a, b, d = xy(-0.64 + u * 0.88, 0.93), xy(-0.9, -0.54), xy(0.94, -0.54)
        tri = g.olympiad_triangle(a, b, d)
        ring(tri["circumcircle"], "muted")
        out.append(path([a, b, d], "cyan", 3, closed=True))
        if mode == "euler":
            o, h = tri["O"], tri["H"]
            v = g._scale(g._scale(g._sub(h, o), 1 / g._dist(o, h)), 0.26 * scale)
            guide(g._sub(o, v), g._add(h, v), "amber")
            marker(o, "O", "amber")
            marker(tri["G"], "G", "ink")
            marker(h, "H", "emerald")
        else:
            v = [a, b, d]
            for i, p in enumerate(v):
                guide(p, g._intersection(g.line(p, tri["K"]), g.line(v[(i + 1) % 3], v[(i + 2) % 3])), "amber")
            marker(tri["K"], "K", "amber")
        for p, name in zip([a, b, d], "ABC"):
            marker(p, name)
    return out
