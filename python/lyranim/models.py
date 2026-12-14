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
