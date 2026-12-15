"""Offline port of the browser's ``parseTape`` structural checks.

The TypeScript validator in ``src/tape.ts`` is the authority: the player runs
it again on every tape it mounts. This port lets Python code, notebooks and CI
reject malformed payloads before they reach a browser. Every check here mirrors
a check there. Where the browser needs a full engine (KaTeX macros, the
probability, routing and field-evolution models) this port verifies only the
outer shape and says so in :data:`SHALLOW_MODELS`.
"""

from __future__ import annotations

import json
import math
import re
from typing import Any, Dict, Iterable, List, Mapping, Optional

from ._num import total

__all__ = [
    "TapeError",
    "validate_tape",
    "is_valid_tape",
    "THEMES",
    "PAINTS",
    "EASES",
    "SHALLOW_MODELS",
]

THEMES: Dict[str, Dict[str, str]] = {
    "obsidian-cinema": {
        "paper": "#070B14",
        "ink": "#F3F6FC",
        "muted": "#ABBED5",
        "cyan": "#54DEFA",
        "amber": "#FFCA73",
        "emerald": "#56EDB3",
        "coral": "#FF887A",
        "violet": "#BCACFF",
        "minor": "#152135",
        "major": "#2A405B",
    },
    "warm-monograph": {
        "paper": "#FAF8F3",
        "ink": "#171822",
        "muted": "#4E5664",
        "cyan": "#00647B",
        "amber": "#8B4C03",
        "emerald": "#006348",
        "coral": "#A02F2B",
        "violet": "#5E4295",
        "minor": "#E9E5DD",
        "major": "#C8C4BD",
    },
}
PAINTS = tuple(THEMES["obsidian-cinema"])
#: Named easing curves accepted by ``src/easing.ts`` (``rates``).
EASES = (
    "linear",
    "smooth",
    "thereAndBack",
    "rushInto",
    "rushFrom",
    "runningStart",
    "wiggle",
    "spring",
)
#: Model types whose inner numerics are checked only by the browser engine.
SHALLOW_MODELS = ("signal", "markov", "density", "attention", "tensor")

_HEX = re.compile(r"^#[0-9a-fA-F]{6}$")
_ID = re.compile(r"^[a-zA-Z][A-Za-z0-9_-]{0,79}$")
_DASH = re.compile(r"^[0-9., ]{1,100}$")
_KNOWN = ("path", "tex", "text", "arrow", "dot")
_EFFECTS = (
    "create",
    "write",
    "move",
    "along",
    "morph",
    "match",
    "fade",
    "indicate",
    "cancel",
)


class TapeError(ValueError):
    """A tape violates the v1 schema. ``where`` is a JSON-pointer-like location."""

    def __init__(self, message: str, where: str = ""):
        self.where = where
        super().__init__(f"{message} at {where}" if where else message)


def _num(x: Any) -> bool:
    return type(x) in (int, float) and math.isfinite(x)


def _int(x: Any) -> bool:
    return type(x) is int or (type(x) is float and x.is_integer())


def _point(p: Any) -> bool:
    return isinstance(p, (list, tuple)) and len(p) == 2 and all(_num(x) for x in p)


def _xyz(p: Any) -> bool:
    return isinstance(p, (list, tuple)) and len(p) == 3 and all(_num(x) for x in p)


def _bounds(b: Any) -> bool:
    return (
        isinstance(b, (list, tuple))
        and len(b) == 4
        and all(_num(x) for x in b)
        and b[0] < b[1]
        and b[2] < b[3]
    )


def _unit(x: Any) -> bool:
    return _num(x) and 0 <= x <= 1


def _valid_id(x: Any) -> bool:
    return isinstance(x, str) and bool(_ID.match(x))


def _pos(x: Any) -> bool:
    return _num(x) and x > 0


def _resolve(color: Any, where: str) -> None:
    def paint(p: Any) -> bool:
        return isinstance(p, str) and (bool(_HEX.match(p)) or p in PAINTS)

    if isinstance(color, dict):
        if not (paint(color.get("dark")) and paint(color.get("light"))):
            raise TapeError("Invalid dual-theme paint", where)
        return
    if not paint(color):
        raise TapeError(f"Unknown paint {color!r}", where)


def _timing(c: Any, where: str) -> None:
    if not isinstance(c, dict):
        raise TapeError("Invalid timing", where)
    start: Any = c.get("start")
    duration: Any = c.get("duration")
    ease: Any = c.get("ease")
    if not (_num(start) and _num(duration) and start >= 0 and duration >= 0):
        raise TapeError("Invalid timing", where)
    if ease is not None:
        if isinstance(ease, list):
            if not (2 <= len(ease) <= 64 and all(_num(x) for x in ease)):
                raise TapeError("Invalid timing", where)
        elif ease not in EASES:
            raise TapeError("Invalid timing", where)


def _geometry(p: Any) -> bool:
    if not isinstance(p, dict) or not isinstance(p.get("points"), list):
        return False
    pts = p["points"]
    if len(pts) > 200000 or not all(_point(q) for q in pts):
        return False
    if p.get("closed") is not None and type(p["closed"]) is not bool:
        return False
    cubics = p.get("cubics")
    if cubics is None:
        return True
    if not isinstance(cubics, list) or not 0 < len(cubics) <= 50000:
        return False
    for i, c in enumerate(cubics):
        if not (isinstance(c, list) and len(c) == 4 and all(_point(q) for q in c)):
            return False
        if i and math.dist(c[0], cubics[i - 1][3]) >= 1e-7:
            return False
    return (
        len(pts) >= 2
        and math.dist(pts[0], cubics[0][0]) < 1e-7
        and math.dist(pts[-1], cubics[-1][3]) < 1e-7
    )


def _structure(m: Mapping[str, Any], where: str) -> None:
    s: Any = m.get("structure")
    atoms = s.get("atoms") if isinstance(s, dict) else None
    bonds = s.get("bonds") if isinstance(s, dict) else None
    if (
        not isinstance(atoms, list)
        or not 0 < len(atoms) <= 100000
        or not isinstance(bonds, list)
        or len(bonds) > 250000
    ):
        raise TapeError("Invalid atoms or bonds", where)
    for a in atoms:
        if (
            not isinstance(a, dict)
            or not _xyz(a.get("position"))
            or not isinstance(a.get("element"), str)
            or not re.match(r"^[A-Z][a-z]?$", a["element"])
            or ("occupancy" in a and not _unit(a["occupancy"]))
        ):
            raise TapeError("Invalid atoms or bonds", where)
    for b in bonds:
        if (
            not isinstance(b, list)
            or len(b) != 2
            or b[0] == b[1]
            or not all(type(i) is int and 0 <= i < len(atoms) for i in b)
        ):
            raise TapeError("Invalid atoms or bonds", where)
    basis = s.get("basis")
    if basis is not None:
        if not (isinstance(basis, list) and len(basis) == 3 and all(map(_xyz, basis))):
            raise TapeError("Invalid lattice basis", where)
        (a1, a2, a3), (b1, b2, b3), (c1, c2, c3) = basis
        det = a1 * (b2 * c3 - b3 * c2) - a2 * (b1 * c3 - b3 * c1) + a3 * (b1 * c2 - b2 * c1)
        if abs(det) < 1e-12:
            raise TapeError("Degenerate lattice basis", where)
    cell = m.get("cell", m.get("type") == "crystal")
    if (cell or m.get("plane") is not None) and basis is None:
        raise TapeError("A unit cell is required", where)
    if m.get("plane") is not None and not _xyz(m["plane"]):
        raise TapeError("Invalid Miller plane", where)
    radii = list((m.get("radii") or {}).values())
    if (m.get("origin") is not None and not _xyz(m["origin"])) or not all(
        _pos(r) for r in [m.get("ballScale", 1), *radii]
    ):
        raise TapeError("Invalid molecular parameters", where)
    for c in (m.get("colors") or {}).values():
        _resolve(c, where)
    if len(atoms) > 4096 or len(bonds) > 8192:
        raise TapeError("Molecular model too large", where)


def _model(m: Any, where: str) -> None:
    if not isinstance(m, dict):
        raise TapeError("Invalid model", where)
    _timing(m.get("timing"), where + "/timing")
    if (
        not _point(m.get("center"))
        or not _pos(m.get("scale"))
        or (m.get("range") is not None and not _point(m["range"]))
    ):
        raise TapeError("Invalid model coordinates", where)
    for key in ("camera", "end"):
        view = m.get(key)
        if view is None:
            continue
        if not isinstance(view, dict) or any(
            view.get(k) is not None and not _num(view[k])
            for k in ("phi", "theta", "gamma", "focal")
        ):
            raise TapeError("Invalid 3D camera", where)
        if (view.get("focal") is not None and view["focal"] <= 0) or (
            view.get("projection") is not None
            and view["projection"] not in ("perspective", "orthographic")
        ):
            raise TapeError("Invalid 3D camera", where)
    t = m.get("type")
    if t == "locus":
        v = m.get("points")
        if (
            not isinstance(v, list)
            or not 2 <= len(v) <= 4096
            or not all(map(_point, v))
            or "slider" in m
            and not _valid_id(m["slider"])
            or "label" in m
            and (not isinstance(m["label"], str) or not 0 < len(m["label"]) <= 256)
        ):
            raise TapeError("Invalid locus", where)
        if "meter" in m:
            r = m["meter"]
            if (
                not isinstance(r, dict)
                or not _num(r.get("target"))
                or not _num(r.get("tolerance", 0))
                or r.get("tolerance", 0) < 0
                or "at" in r
                and not _point(r["at"])
                or "values" in r
                and (
                    not isinstance(r["values"], list)
                    or len(r["values"]) != len(v)
                    or not all(map(_num, r["values"]))
                )
            ):
                raise TapeError("Invalid meter", where)
    elif t == "olympiad":
        mode = m.get("construction")
        if mode not in ("euler", "symmedian", "radical", "inversion", "cyclic", "convex") or (
            "handle" in m and (mode not in ("cyclic", "convex") or not _valid_id(m["handle"]))
        ):
            raise TapeError("Invalid construction", where)
    elif t == "inequality":
        samples = m.get("samples")
        if (
            not isinstance(samples, list)
            or not 2 <= len(samples) <= 4096
            or any(not _xyz(p) or p[1] > p[2] or (i and p[0] <= samples[i - 1][0]) for i, p in enumerate(samples))
        ):
            raise TapeError("Invalid envelope", where)
    elif t == "lattice":
        n = m.get("modulus")
        if not _int(n) or not 2 <= n <= 120:
            raise TapeError("Invalid modulus", where)
    elif t in ("crystal", "molecule"):
        _structure(m, where)
    elif t in SHALLOW_MODELS:
        pass  # Engine-level numerics: verified by the browser on mount.
    elif t == "fourier":
        n = m.get("samples", 512)
        h, contours, circles = m.get("harmonics"), m.get("contours"), m.get("circles")
        if (
            type(h) is not int
            or not 1 <= h <= 1024
            or type(n) is not int
            or not 2 <= n <= 8192
            or (circles is not None and not (type(circles) is int and 0 <= circles <= 1024))
            or not isinstance(contours, list)
            or not 0 < len(contours) <= 128
            or any(
                not isinstance(c, list) or not 2 <= len(c) <= 65536 or not all(map(_point, c))
                for c in contours
            )
            or len(contours) * n * min(h, n) > 16000000
        ):
            raise TapeError("Invalid Fourier contours", where)
        if m.get("color") is not None:
            _resolve(m["color"], where)
    elif t == "ode":
        _ode(m, where)
    elif t == "sphere":
        v = m.get("vertices")
        if m.get("construction") not in ("medians", "polar", "lunes", "triangle") or not (
            isinstance(v, list) and len(v) == 3 and all(map(_xyz, v))
        ):
            raise TapeError("Invalid spherical construction", where)
        a, b, c = (_unit3(p) for p in v)
        cross = (
            b[1] * c[2] - b[2] * c[1],
            b[2] * c[0] - b[0] * c[2],
            b[0] * c[1] - b[1] * c[0],
        )
        if abs(total(x * y for x, y in zip(a, cross))) < 1e-14:
            raise TapeError("Degenerate spherical triangle", where)
        cam_focal = (m.get("camera") or {}).get("focal", 6)
        for view in (m.get("camera"), m.get("end")):
            if (
                view
                and view.get("projection") == "perspective"
                and view.get("focal", cam_focal) <= 1
            ):
                raise TapeError("Eye inside sphere", where)
    elif t in ("tusi", "stereographic"):
        if m.get("turns") is not None and not _num(m["turns"]):
            raise TapeError("Invalid angular velocity", where)
        if t == "tusi" and m.get("spatial") is not None and type(m["spatial"]) is not bool:
            raise TapeError("Invalid spatial setting", where)
        p = m.get("point")
        if t == "stereographic" and p is not None and not (_point(p) and math.hypot(*p) > 0):
            raise TapeError("Invalid projection point", where)
    elif t == "honeycomb":
        p, q, layers = m.get("p"), m.get("q"), m.get("layers", 2)
        target = m.get("target")
        if (
            type(p) is not int
            or type(q) is not int
            or not 3 <= p <= 128
            or not 3 <= q <= 1024
            or (p - 2) * (q - 2) <= 4
            or type(layers) is not int
            or not 0 <= layers <= 12
            or (m.get("rotation") is not None and not _num(m["rotation"]))
            or (target and (not _point(target) or math.hypot(*target) >= 1))
        ):
            raise TapeError("Invalid hyperbolic tiling", where)
    elif t == "tikz":
        src = m.get("source")
        if (
            not isinstance(src, str)
            or not src.strip()
            or len(src) > 250000
            or not m["timing"]["duration"] > 0
            or (m.get("defaults") and not all(_num(x) for x in m["defaults"].values()))
        ):
            raise TapeError("Invalid TikZ model", where)
    elif t == "walk":
        if m.get("color") is not None:
            _resolve(m["color"], where)
        pts = m.get("points")
        if (
            (m.get("rim") is not None and type(m["rim"]) is not bool)
            or not isinstance(pts, list)
            or not 0 < len(pts) <= 200000
            or not all(map(_point, pts))
        ):
            raise TapeError("Invalid walk", where)
    elif t == "triangle":
        v, handles = m.get("vertices"), m.get("handles")
        if (
            (m.get("staged") is not None and type(m["staged"]) is not bool)
            or not isinstance(v, list)
            or len(v) != 3
            or not all(map(_point, v))
            or (m.get("bounds") is not None and not _bounds(m["bounds"]))
            or (
                handles is not None
                and (
                    not isinstance(handles, list)
                    or len(handles) != 3
                    or len(set(handles)) != 3
                    or not all(isinstance(h, str) and h for h in handles)
                )
            )
        ):
            raise TapeError("Expected three vertices", where)
    elif t == "sums":
        d: Any = m.get("domain")
        if (
            m.get("curve") not in ("bell", "sine", "square")
            or m.get("method") not in ("left", "right", "midpoint", "trapezoid", "lower", "upper")
            or (m.get("stretch") is not None and not _num(m["stretch"]))
            or (m.get("readout") is not None and not _point(m["readout"]))
            or not _point(d)
            or d[0] >= d[1]
        ):
            raise TapeError("Invalid sum", where)
    elif t == "conformal":
        div = m.get("divisions")
        if (
            m.get("map") not in ("reciprocal", "exp", "log", "square")
            or not _bounds(m.get("domain"))
            or (m.get("output") is not None and not _bounds(m["output"]))
            or (div is not None and not (type(div) is int and 0 < div <= 512))
        ):
            raise TapeError("Invalid conformal map", where)
    elif t == "linear":
        mat = m.get("matrix")
        if (
            not isinstance(mat, list)
            or len(mat) != 2
            or not all(map(_point, mat))
            or (m.get("domain") is not None and not _bounds(m["domain"]))
            or (m.get("warp") is not None and not _num(m["warp"]))
        ):
            raise TapeError("Expected 2 by 2 matrix", where)
    elif t == "phasors":
        n = m.get("n")
        if (
            not _num(m.get("sigma"))
            or (m.get("readout") is not None and not _point(m["readout"]))
            or not (type(n) is int and 0 < n <= 4096)
        ):
            raise TapeError("Invalid Dirichlet sum", where)
    elif t == "mesh":
        shape = m.get("shape")
        if isinstance(shape, list):
            if len(shape) > 50000 or any(
                not isinstance(f, dict)
                or not isinstance(f.get("vertices"), list)
                or len(f["vertices"]) < 3
                or not all(map(_xyz, f["vertices"]))
                or not isinstance(f.get("color"), str)
                or not _HEX.match(f["color"])
                or (f.get("wire") is not None and not _HEX.match(str(f["wire"])))
                for f in shape
            ):
                raise TapeError("Invalid mesh", where)
        elif shape not in ("saddle", "torus", "wave", "crystal"):
            raise TapeError("Unknown surface", where)
    else:
        raise TapeError(f"Unknown model {t!r}", where)


def _unit3(p):
    n = math.sqrt(total(x * x for x in p))
    if not n:
        return (0.0, 0.0, 0.0)
    return tuple(x / n for x in p)


ODE_SYSTEMS = ("lorenz", "pendulum", "lotkaVolterra", "vanDerPol")


def _ode(m: Mapping[str, Any], where: str) -> None:
    f: Any = m.get("system")
    dim = 3 if f == "lorenz" else 2
    if isinstance(f, str):
        ok = f in ODE_SYSTEMS
    else:
        vec = f.get("vectors") if isinstance(f, dict) else None
        ok = (
            isinstance(f, dict)
            and _bounds(f.get("bounds"))
            and isinstance(vec, list)
            and 2 <= len(vec) <= 129
            and all(
                isinstance(row, list)
                and 2 <= len(row) <= 129
                and len(row) == len(vec[0])
                and all(map(_point, row))
                for row in vec
            )
        )
    if not ok:
        raise TapeError("Invalid differential system", where)
    init: Any = m.get("initial")
    params: Any = m.get("parameters")
    samples: Any = m.get("samples")
    if (
        not isinstance(init, list)
        or len(init) != dim
        or not all(map(_num, init))
        or not _pos(m.get("horizon"))
        or (params is not None and (not isinstance(params, list) or len(params) > 4 or not all(map(_num, params))))
        or (m.get("handle") is not None and not _valid_id(m["handle"]))
        or (m.get("origin") is not None and not _point(m["origin"]))
        or (m.get("bounds") is not None and not _bounds(m["bounds"]))
        or (samples is not None and not (type(samples) is int and 0 < samples < 50000))
    ):
        raise TapeError("Invalid trajectory", where)
    bounds: Any = m.get("bounds") or (None if isinstance(f, str) else f["bounds"])
    if bounds and not _inside((init[0], init[dim - 1]), bounds):
        raise TapeError("Initial state outside phase window", where)
    if (
        not isinstance(f, str)
        and bounds
        and (
            not _inside((bounds[0], bounds[2]), f["bounds"])
            or not _inside((bounds[1], bounds[3]), f["bounds"])
        )
    ):
        raise TapeError("Trajectory outside sampled field", where)
    if m.get("color") is not None:
        _resolve(m["color"], where)


def _inside(p, b) -> bool:
    return b[0] <= p[0] <= b[1] and b[2] <= p[1] <= b[3]


def _item(item: Any, where: str, nested: bool = False) -> None:
    if not isinstance(item, dict):
        raise TapeError("Unknown item", where)
    kind = item.get("kind")
    allowed = _KNOWN if nested else _KNOWN + ("redraw", "model", "legacy", "field")
    if kind not in allowed:
        raise TapeError(f"Unknown item {kind!r}", where)
    span = item.get("sourceSpan")
    if span and not (
        type(span.get("start")) is int
        and type(span.get("end")) is int
        and 0 <= span["start"] <= span["end"]
    ):
        raise TapeError("Invalid source range", where)
    if item.get("color") is not None:
        _resolve(item["color"], where)
    if kind in ("dot", "text", "tex", "field") and not _point(item.get("at")):
        raise TapeError("Invalid position", where)
    if "fixedInFrame" in item and (
        type(item["fixedInFrame"]) is not bool
        or (
            item["fixedInFrame"]
            and (
                item["kind"] not in ("path", "tex", "text")
                or item.get("cubics")
                or item.get("dock")
                or any(e.get("kind") in ("morph", "along") for e in item.get("effects", []) if isinstance(e, dict))
            )
        )
    ):
        raise TapeError("Invalid fixed item", where)
    if "opacity" in item and not _unit(item["opacity"]):
        raise TapeError("Invalid opacity", where)
    if kind in ("tex", "text"):
        _text(item, where)
    if kind == "path":
        _path(item, where)
    if kind == "dot":
        r = item.get("radius")
        if type(item.get("constrained", False)) is not bool or (item.get("draggable") and not item.get("id")) or (
            r is not None and not (_num(r) and 0 < r < 50000)
        ):
            raise TapeError("Invalid point or missing handle ID", where)
    if kind == "arrow" and not (_valid_id(item.get("from")) and _valid_id(item.get("to"))):
        raise TapeError("Invalid dependency ID", where)
    if kind == "field":
        rows = item.get("rows")
        limit = 257 if item.get("evolution") else 256
        if (
            not (_pos(item.get("width")) and _pos(item.get("height")))
            or not isinstance(rows, list)
            or not 2 <= len(rows) <= limit
            or any(
                not isinstance(r, list)
                or len(r) != len(rows[0])
                or not 2 <= len(r) <= limit
                or any(not isinstance(c, str) or not _HEX.match(c) for c in r)
                for r in rows
            )
        ):
            raise TapeError("Invalid field", where)
    if kind == "model":
        _model(item.get("model"), where + "/model")
    if kind == "redraw":
        _timing(item.get("timing"), where + "/timing")
        frames = item.get("frames")
        if (
            type(item.get("discrete", False)) is not bool
            or not _point(item.get("range"))
            or not isinstance(frames, list)
            or not 0 < len(frames) <= 10001
        ):
            raise TapeError("Invalid redraw track", where)
        for i, frame in enumerate(frames):
            if not isinstance(frame, list):
                raise TapeError("Invalid redraw track", f"{where}/frames/{i}")
            for j, p in enumerate(frame):
                _item(p, f"{where}/frames/{i}/{j}", nested=True)
    contour = len(item["points"]) if kind == "path" else 0
    for k, e in enumerate(item.get("effects") or []):
        _effect(item, e, f"{where}/effects/{k}", contour)
        if e["kind"] == "morph":
            contour = len(e["to"][0]["points"]) if len(e["to"]) == 1 else 0


def _text(item, where):
    r = item.get("reason")
    if r is not None:
        if (
            not isinstance(r, dict)
            or not isinstance(r.get("title"), str)
            or not r["title"].strip()
            or len(r["title"]) > 512
            or any(
                r.get(k) is not None and (not isinstance(r[k], str) or len(r[k]) > 8192)
                for k in ("body", "tex", "lean")
            )
        ):
            raise TapeError("Invalid justification", where)
        lines = r.get("lines")
        if lines is not None and not (
            type(lines.get("start")) is int
            and type(lines.get("end")) is int
            and 1 <= lines["start"] <= lines["end"]
        ):
            raise TapeError("Invalid justification", where)
    v = item.get("value")
    size = item.get("size")
    if (
        not isinstance(v, str)
        or len(v) > 8192
        or (size is not None and not (_num(size) and 0 < size <= 4096))
        or (item.get("tracking") is not None and not _num(item["tracking"]))
        or (item.get("weight") is not None and not _num(item["weight"]))
        or (item.get("gap") is not None and not (_num(item["gap"]) and item["gap"] >= 0))
        or item.get("reveal", "wipe") not in ("wipe", "scale")
        or item.get("prefer", "auto") not in ("avoid", "auto")
        or item.get("align", "left") not in ("left", "center", "right")
        or item.get("family", "serif") not in ("serif", "sans", "mono")
    ):
        raise TapeError("Invalid text", where)
    if item.get("normal") and not _point(item["normal"]):
        raise TapeError("Invalid normal", where)


def _path(item, where):
    width = item.get("width")
    if (
        not _geometry(item)
        or (width is not None and not (_num(width) and 0 <= width <= 4096))
        or ("fillOpacity" in item and not _unit(item["fillOpacity"]))
    ):
        raise TapeError("Invalid path", where)
    if item.get("tip") is not None and item["tip"] not in ("stealth", "latex", "mapsto", "hook", "twohead"):
        raise TapeError("Invalid arrow tip", where)
    dock = item.get("dock")
    if dock and (
        (dock.get("from") is not None and not _valid_id(dock["from"]))
        or (dock.get("to") is not None and not _valid_id(dock["to"]))
        or (dock.get("pad") is not None and not (_num(dock["pad"]) and dock["pad"] >= 0))
    ):
        raise TapeError("Invalid docking", where)
    if "ball" in item and (type(item["ball"]) is not bool or not item.get("fill")):
        raise TapeError("Ball shading requires fill", where)
    if item.get("fill") is not None:
        _resolve(item["fill"], where)
    if item.get("dash") and not _DASH.match(str(item["dash"])):
        raise TapeError("Invalid dash pattern", where)


def _effect(item, e, where, contour):
    _timing(e, where)
    kind = e.get("kind")
    if kind not in _EFFECTS:
        raise TapeError(f"Unknown effect {kind!r}", where)
    if kind == "along":
        route = e.get("route")
        if not _geometry(route) or not route["points"]:
            raise TapeError("Invalid motion route", where)
    if kind == "morph":
        to = e.get("to")
        if (
            item.get("kind") != "path"
            or not item.get("points")
            or not isinstance(to, list)
            or not 0 < len(to) <= 256
            or not all(_geometry(p) and p["points"] for p in to)
            or type(e.get("pointwise", False)) is not bool
            or e.get("pointwise") and (len(to) != 1 or len(to[0]["points"]) != contour)
        ):
            raise TapeError("Invalid morph", where)
    if kind == "move" and (
        not _point(e.get("to"))
        or ("scale" in e and (item["kind"] not in ("tex", "text") or not _num(e["scale"]) or e["scale"] <= 0))
    ):
        raise TapeError("Invalid motion", where)
    arc = e.get("pathArc")
    if arc is not None and (not _num(arc) or abs(arc) >= 2 * math.pi):
        raise TapeError("Arc must be shorter than one turn", where)
    if kind == "match":
        hl, subs, span = e.get("highlight"), e.get("substitutions"), e.get("sourceSpan")
        if (
            e.get("unmatched", "fade") not in ("fade", "scale")
            or (e.get("trail") is not None and type(e["trail"]) is not bool)
            or (hl is not None and (not isinstance(hl, list) or len(hl) > 1024 or not all(map(_valid_id, hl))))
            or (
                span is not None
                and not (
                    type(span.get("start")) is int
                    and type(span.get("end")) is int
                    and 0 <= span["start"] <= span["end"]
                )
            )
            or (
                subs is not None
                and (
                    not isinstance(subs, dict)
                    or len(subs) > 128
                    or any(
                        not k or len(k) > 256 or not isinstance(v, str) or not v or len(v) > 256
                        for k, v in subs.items()
                    )
                )
            )
        ):
            raise TapeError("Invalid substitutions", where)
        if item.get("kind") != "tex" or not isinstance(e.get("tex"), str) or len(e["tex"]) > 8192:
            raise TapeError("Missing target math", where)
    if kind == "cancel":
        ids = e.get("ids")
        if item.get("kind") != "tex" or not isinstance(ids, list) or not ids or not all(map(_valid_id, ids)):
            raise TapeError("Invalid cancellation", where)


def validate_tape(tape: Any) -> Dict[str, Any]:
    """Check a v1 tape (dict or JSON text) and return it as a dict.

    Raises :class:`TapeError` with the location of the first violation.
    """
    t = json.loads(tape) if isinstance(tape, (str, bytes)) else tape
    if (
        not isinstance(t, dict)
        or t.get("version") != 1
        or not isinstance(t.get("title"), str)
        or not t["title"].strip()
        or not isinstance(t.get("blocks"), list)
        or not 0 < len(t["blocks"]) <= 10000
        or not _pos(t.get("duration"))
    ):
        raise TapeError("Invalid LyranimTapeV1")
    if t.get("theme") is not None and t["theme"] not in THEMES:
        raise TapeError("Unknown theme", "/theme")
    duration = t["duration"]
    timeline = t.get("timeline")
    if timeline is not None:
        if not isinstance(timeline, list) or len(timeline) > 10000:
            raise TapeError("Invalid timeline", "/timeline")
        named, prev = set(), 0
        for i, c in enumerate(timeline):
            if (
                not isinstance(c, dict)
                or not _valid_id(c.get("id"))
                or c["id"] in named
                or not _num(c.get("time"))
                or c["time"] < prev
                or c["time"] > duration
            ):
                raise TapeError("Invalid or duplicate timeline cue", f"/timeline/{i}")
            named.add(c["id"])
            prev = c["time"]
    ids, last = set(), -1
    blocks = None
    for i, b in enumerate(t["blocks"]):
        where = f"/blocks/{i}"
        if (
            not isinstance(b, dict)
            or not isinstance(b.get("id"), str)
            or not b["id"]
            or b["id"] in ids
            or not isinstance(b.get("items"), list)
            or not _num(b.get("height"))
            or not _num(b.get("start"))
            or not (0 < b["height"] <= 50000)
            or not (0 <= b["start"] <= duration and b["start"] >= last)
        ):
            raise TapeError(f"Invalid block {b.get('id') if isinstance(b, dict) else b}", where)
        ids.add(b["id"])
        last = b["start"]
        if len(b["items"]) > 100000:
            raise TapeError("Too many items", where)
        expanded = None
        for j, item in enumerate(b["items"]):
            if isinstance(item, dict) and item.get("kind") == "redraw" and "steps" in item:
                from .discrete import DPTable, TreeStepDiff

                try:
                    item = item.copy()
                    steps = item.pop("steps")
                    if (
                        "frames" in item
                        or not isinstance(steps, dict)
                        or ("tables" in steps) == ("trees" in steps)
                    ):
                        raise ValueError("Invalid steps")
                    opts = {k: steps[k] for k in ("start", "interval", "slider") if k in steps}
                    if "tables" in steps:
                        opts.update({k: steps[k] for k in ("center", "cell") if k in steps})
                        item.update(DPTable(steps["tables"], **opts))
                    else:
                        item.update(TreeStepDiff(steps["trees"], **opts))
                except (ValueError, TypeError, AttributeError, KeyError, IndexError, OverflowError) as e:
                    raise TapeError("Invalid steps", f"{where}/items/{j}/steps") from e
                if expanded is None:
                    expanded = b["items"].copy()
                expanded[j] = item
            _item(item, f"{where}/items/{j}")
        if expanded is not None:
            if blocks is None:
                blocks = t["blocks"].copy()
            blocks[i] = dict(b, items=expanded)
        if "loupe" in b:
            lens = b["loupe"]
            if (
                not isinstance(lens, dict)
                or not _point(lens.get("center"))
                or not _point(lens.get("at"))
                or not _pos(lens.get("zoom"))
                or not _pos(lens.get("radius"))
                or lens["radius"] > 480
                or not _num(lens.get("start"))
                or lens["start"] < 0
                or not isinstance(lens.get("track", []), list)
                or len(lens.get("track", [])) > 10000
            ):
                raise TapeError("Invalid loupe", where)
            for k, f in enumerate(lens.get("track", [])):
                _timing(f, f"{where}/loupe/track/{k}")
                if not _point(f.get("center")) or not _pos(f.get("zoom")):
                    raise TapeError("Invalid loupe pose", where)
        for k, f in enumerate(b.get("focus") or []):
            _timing(f, f"{where}/focus/{k}")
            if not _point(f.get("center")) or not _pos(f.get("zoom")):
                raise TapeError("Invalid camera", f"{where}/focus/{k}")
    for i, s in enumerate(t.get("strokes") or []):
        if (
            not isinstance(s, dict)
            or s.get("blockId") not in ids
            or not isinstance(s.get("color"), str)
            or not _HEX.match(s["color"])
            or not (_num(s.get("width")) and 0 < s["width"] < 128)
            or any(not (_num(p.get("localX")) and _num(p.get("localY"))) for p in s.get("points", []))
        ):
            raise TapeError("Invalid anchored stroke", f"/strokes/{i}")
    names = set()
    for i, x in enumerate(t.get("sliders") or []):
        vals = [x.get(k) for k in ("min", "max", "step", "value")] if isinstance(x, dict) else []
        if (
            not isinstance(x, dict)
            or not _valid_id(x.get("name"))
            or x["name"] in names
            or (x.get("blockId") is not None and x["blockId"] not in ids)
            or not all(map(_num, vals))
            or not (x["min"] <= x["value"] <= x["max"] and x["max"] > x["min"] and x["step"] > 0)
        ):
            raise TapeError("Invalid slider", f"/sliders/{i}")
        names.add(x["name"])
    units = {x["name"] for x in t.get("sliders") or [] if x["min"] == 0 and x["max"] == 1}
    for block in t["blocks"]:
        for item in block["items"]:
            if item["kind"] == "model":
                m = item["model"]
                if m["type"] == "locus" and m.get("slider") and m["slider"] not in units:
                    raise TapeError("Expected a unit slider", "/sliders")
    return dict(t, blocks=blocks) if blocks is not None else t


def is_valid_tape(tape: Any) -> bool:
    try:
        validate_tape(tape)
    except (TapeError, ValueError, TypeError, AttributeError, KeyError):
        return False
    return True


def walk_items(tape: Mapping[str, Any]) -> Iterable[Dict[str, Any]]:
    """Yield every top-level item of every block."""
    for b in tape.get("blocks", []):
        yield from b.get("items", [])


def tex_values(tape: Mapping[str, Any]) -> List[str]:
    """Every TeX string a tape typesets, including match targets."""
    out: List[str] = []
    for item in walk_items(tape):
        if item.get("kind") == "tex":
            out.append(item["value"])
            out += [e["tex"] for e in item.get("effects", []) if e.get("kind") == "match"]
    return out


def first_error(tape: Any) -> Optional[str]:
    try:
        validate_tape(tape)
    except (TapeError, ValueError, TypeError, AttributeError, KeyError) as e:
        return str(e)
    return None
