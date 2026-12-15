"""Translate literal Manim Community scenes into Lyranim v1 tapes.

The reader parses source with :mod:`ast` and interprets a bounded,
side-effect-free subset of Python itself: it never imports, executes,
``eval``s or ``compile``s the input. Top-level code outside the selected
Scene class never runs; simple module constants are evaluated by the same
interpreter. Every step counts against a budget, loops and recursion are
capped, and integers are size-limited, so hostile input fails with a
diagnostic instead of hanging.

The npm CLI restores this standalone reader from its bundled resource and
runs ``python3 -I manim.py [Scene] < file.py`` with the standard library alone.

Coordinates: Manim's 14.2 x 8 unit frame maps to Lyranim's 960 x 540 logical
pixels at 67.5 px per unit, y flipped. Font size 48 (Manim's default) maps to
40 px math. Text extents for ``next_to``, ``arrange`` and collision checks are
estimated from glyph counts, so they can be off by about 20 percent.
"""

from __future__ import annotations

import ast
import copy
import json
import math
import re
import sys

__all__ = ["convert", "translate", "TranslationResult", "main"]

UNIT = 67.5
FRAME_X = 480 / UNIT  # 7.111...
FRAME_Y = 4.0
TEX_SCALE = 40 / 48
MAX_BYTES = 200000
STEP_BUDGET = 2_000_000
MAX_LOOP = 10_000
MAX_DEPTH = 64
MAX_SEQ = 100_000
REDRAW_FPS = 24
REDRAW_MAX_FRAMES = 480

COLORS = {
    "WHITE": "ink",
    "BLACK": "paper",
    "GRAY": "muted",
    "GREY": "muted",
    "LIGHT_GRAY": "muted",
    "LIGHT_GREY": "muted",
    "DARK_GRAY": "major",
    "DARK_GREY": "major",
    "LIGHTER_GRAY": "muted",
    "BLUE": "cyan",
    "TEAL": "emerald",
    "GREEN": "emerald",
    "RED": "coral",
    "PINK": "coral",
    "LIGHT_PINK": "coral",
    "MAROON": "coral",
    "ORANGE": "amber",
    "YELLOW": "amber",
    "GOLD": "amber",
    "LIGHT_BROWN": "amber",
    "DARK_BROWN": "amber",
    "PURPLE": "violet",
    "PURE_RED": "coral",
    "PURE_GREEN": "emerald",
    "PURE_BLUE": "cyan",
}
for _base in ("BLUE", "TEAL", "GREEN", "RED", "MAROON", "YELLOW", "GOLD", "PURPLE", "GRAY", "GREY"):
    for _suffix in "ABCDE":
        COLORS[f"{_base}_{_suffix}"] = COLORS[_base]

RATE_FUNCS = {
    "linear": "linear",
    "smooth": "smooth",
    "there_and_back": "thereAndBack",
    "rush_into": "rushInto",
    "rush_from": "rushFrom",
    "running_start": "runningStart",
    "wiggle": "wiggle",
    "double_smooth": "smooth",
    "ease_in_out_sine": "smooth",
    "ease_in_out_cubic": "smooth",
    "ease_in_out_quad": "smooth",
}

SCENE_BASES = {"Scene", "MovingCameraScene", "ZoomedScene", "LinearTransformationScene"}
UNSUPPORTED_BASES = {
    "ThreeDScene": "3D Manim scenes are not translated. Use lyranim.models.mesh, sphere or ode for depth-sorted 3D.",
    "SpecialThreeDScene": "3D Manim scenes are not translated. Use lyranim.models.mesh for depth-sorted 3D.",
    "VoiceoverScene": "Voiceover services are not called. Use Scene.narrate(...) and export WebVTT instead.",
}

REVEAL = {
    "Create": "create",
    "ShowCreation": "create",
    "Write": "write",
    "AddTextLetterByLetter": "write",
    "AddTextWordByWord": "write",
    "DrawBorderThenFill": "create",
    "FadeIn": "create",
    "GrowFromCenter": "create",
    "GrowFromPoint": "create",
    "GrowFromEdge": "create",
    "GrowArrow": "create",
    "SpinInFromNothing": "create",
    "SpiralIn": "create",
}
HIDE = {"FadeOut", "Uncreate", "Unwrite", "ShrinkToCenter", "RemoveTextLetterByLetter"}
EMPHASIS = {"Indicate", "Circumscribe", "Flash", "Wiggle", "FocusOn", "ApplyWave", "ShowPassingFlash"}
TRANSFORMS = {
    "Transform",
    "ReplacementTransform",
    "TransformMatchingTex",
    "TransformMatchingShapes",
    "FadeTransform",
    "FadeTransformPieces",
    "TransformFromCopy",
    "ClockwiseTransform",
    "CounterclockwiseTransform",
    "CyclicReplace",
}
COSMETIC = {
    "set_z_index",
    "set_sheen",
    "set_background_stroke",
    "add_background_rectangle",
    "save_state",
    "set_shade_in_3d",
    "suspend_updating",
    "resume_updating",
    "clear_updaters",
    "set_stroke_opacity",
}


# --------------------------------------------------------------------------
# Diagnostics
# --------------------------------------------------------------------------


class Problem(Exception):
    """An unsupported construct. ``hint`` says what to write instead."""

    def __init__(self, node, code, message, hint=None):
        super().__init__(message)
        self.node = node
        self.code = code
        self.message = message
        self.hint = hint


class Diagnostics:
    def __init__(self):
        self.items = []
        self._seen = set()

    def add(self, severity, node, code, message, hint=None, line=None):
        line = line if line is not None else getattr(node, "lineno", 0) or 0
        col = (getattr(node, "col_offset", -1) or 0) + 1 if node is not None else 1
        key = (severity, line, code, message)
        if key in self._seen:
            return
        self._seen.add(key)
        entry = {"severity": severity, "line": line, "col": col, "code": code, "message": message}
        if hint:
            entry["hint"] = hint
        self.items.append(entry)

    def errors(self):
        return [d for d in self.items if d["severity"] == "error"]

    def sorted(self):
        rank = {"error": 0, "warning": 1, "info": 2}
        return sorted(self.items, key=lambda d: (d["line"], rank[d["severity"]], d["code"]))


def format_diagnostic(d, filename="<manim>"):
    text = f"{filename}:{d['line']}:{d['col']}: {d['severity']} {d['code']}: {d['message']}"
    if d.get("hint"):
        text += f"\n    hint: {d['hint']}"
    return text


class TranslationResult(dict):
    """``tape`` (a v1 dict or ``None``), ``diagnostics`` and ``scene``."""

    @property
    def tape(self):
        return self["tape"]

    @property
    def diagnostics(self):
        return self["diagnostics"]

    @property
    def errors(self):
        return [d for d in self["diagnostics"] if d["severity"] == "error"]

    @property
    def warnings(self):
        return [d for d in self["diagnostics"] if d["severity"] == "warning"]


# --------------------------------------------------------------------------
# Values
# --------------------------------------------------------------------------


class Vec(tuple):
    """A numpy-like vector: arithmetic is elementwise."""

    def __repr__(self):
        return f"Vec{tuple(self)}"


def vec(*xs):
    return Vec(float(x) for x in xs)


CONSTANTS = {
    "ORIGIN": vec(0, 0, 0),
    "UP": vec(0, 1, 0),
    "DOWN": vec(0, -1, 0),
    "RIGHT": vec(1, 0, 0),
    "LEFT": vec(-1, 0, 0),
    "IN": vec(0, 0, -1),
    "OUT": vec(0, 0, 1),
    "UL": vec(-1, 1, 0),
    "UR": vec(1, 1, 0),
    "DL": vec(-1, -1, 0),
    "DR": vec(1, -1, 0),
    "X_AXIS": vec(1, 0, 0),
    "Y_AXIS": vec(0, 1, 0),
    "Z_AXIS": vec(0, 0, 1),
    "PI": math.pi,
    "TAU": math.tau,
    "DEGREES": math.pi / 180,
    "E": math.e,
    "SMALL_BUFF": 0.1,
    "MED_SMALL_BUFF": 0.25,
    "MED_LARGE_BUFF": 0.5,
    "LARGE_BUFF": 1.0,
    "DEFAULT_MOBJECT_TO_EDGE_BUFFER": 0.5,
    "DEFAULT_MOBJECT_TO_MOBJECT_BUFFER": 0.25,
    "DEFAULT_FONT_SIZE": 48,
    "DEFAULT_DOT_RADIUS": 0.08,
    "DEFAULT_SMALL_DOT_RADIUS": 0.04,
    "True": True,
    "False": False,
    "None": None,
}
CONSTANTS.update(COLORS)


class Poison:
    """Placeholder for a name whose definition failed to translate."""

    def __init__(self, name, line):
        self.name = name
        self.line = line


class Closure:
    def __init__(self, params, body, env, name, node, is_lambda, defaults=()):
        self.params = params
        self.body = body
        self.env = env
        self.name = name
        self.node = node
        self.is_lambda = is_lambda
        self.defaults = defaults


class Namespace:
    def __init__(self, name, members):
        self.name = name
        self.members = members


class Builtin:
    def __init__(self, name, fn):
        self.name = name
        self.fn = fn


class Bound:
    """A method looked up on a value; resolved when called."""

    def __init__(self, obj, name):
        self.obj = obj
        self.name = name


class Mob:
    """A Manim mobject: a leaf holding one tape item, or a group of leaves."""

    _serial = 0

    def __init__(self, kind, item=None, children=None, node=None, **extra):
        Mob._serial += 1
        self.serial = Mob._serial
        self.kind = kind
        self.item = item
        self.children = list(children or [])
        self.node = node
        self.name = None
        self.on = False
        self.removed = False
        self.extra = extra

    @property
    def leaf(self):
        return self.kind not in ("group", "axes")

    def leaves(self):
        if self.leaf:
            return [self]
        out = []
        for c in self.children:
            out.extend(c.leaves())
        return out


class Tracker:
    def __init__(self, value, node):
        self.value = float(value)
        self.initial = float(value)
        self.keys = []  # (start, end, from, to, ease)
        self.node = node

    def at(self, t):
        v = self.initial
        for start, end, a, b, e in self.keys:
            if t < start:
                break
            if t >= end:
                v = b
            else:
                v = a + (b - a) * ease(e, (t - start) / (end - start))
        return v


class Camera:
    def __init__(self):
        self.center = [0.0, 0.0]
        self.width = 2 * FRAME_X
        self.saved = None


class Proxy:
    """``mob.animate`` with chained method calls."""

    def __init__(self, target, node):
        self.target = target
        self.ops = []
        self.node = node
        self.kw = {}


class Anim:
    def __init__(self, kind, node, mobs=(), **kw):
        self.kind = kind
        self.node = node
        self.mobs = list(mobs)
        self.kw = kw


class Return(Exception):
    def __init__(self, value):
        self.value = value


# --------------------------------------------------------------------------
# Easing (port of src/easing.ts) and small geometry helpers
# --------------------------------------------------------------------------


def _smooth(t):
    return t * t * t * (10 + t * (6 * t - 15))


def _bezier(*o):
    def rate(t):
        v = list(o)
        for n in range(len(v) - 1, 0, -1):
            for i in range(n):
                v[i] = v[i] + (v[i + 1] - v[i]) * t
        return v[0]

    return rate


_RATES = {
    "linear": lambda t: t,
    "smooth": _smooth,
    "thereAndBack": lambda t: _smooth(1 - abs(2 * t - 1)),
    "rushInto": lambda t: 2 * _smooth(t / 2),
    "rushFrom": lambda t: 2 * _smooth(0.5 + t / 2) - 1,
    "runningStart": _bezier(0, 0, -0.45, 0.4, 1, 1),
    "wiggle": lambda t: _smooth(1 - abs(2 * t - 1)) * math.sin(6 * math.pi * t),
    "spring": lambda t: (1 - (1 + 9 * t) * math.exp(-9 * t)) / (1 - 10 * math.exp(-9)),
}


def ease(name, t):
    return _RATES[name or "smooth"](min(max(t, 0.0), 1.0))


def screen(p):
    return [480 + p[0] * UNIT, 270 - p[1] * UNIT]


def translation(a, b, tol=1e-9):
    """The common (dx, dy) if ``b`` is ``a`` rigidly translated, else None."""
    if len(a) != len(b) or not a:
        return None
    dx, dy = b[0][0] - a[0][0], b[0][1] - a[0][1]
    for p, q in zip(a, b):
        if abs(q[0] - p[0] - dx) > tol or abs(q[1] - p[1] - dy) > tol:
            return None
    return [dx, dy]


def unscreen(p):
    return vec((p[0] - 480) / UNIT, (270 - p[1]) / UNIT, 0)


def r6(x):
    v = round(x, 6)
    return int(v) if v == int(v) and abs(v) < 1e15 else v


def tidy(obj):
    if isinstance(obj, float):
        return r6(obj)
    if isinstance(obj, list):
        return [tidy(x) for x in obj]
    if isinstance(obj, dict):
        return {k: tidy(v) for k, v in obj.items()}
    return obj


def arc_mix(a, b, t, theta=0.0):
    if abs(theta) < 1e-6 or (a[0] == b[0] and a[1] == b[1]):
        return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
    d = [b[0] - a[0], b[1] - a[1]]
    h = 1 / (2 * math.tan(theta / 2))
    c = [(a[0] + b[0]) / 2 - d[1] * h, (a[1] + b[1]) / 2 + d[0] * h]
    v = [a[0] - c[0], a[1] - c[1]]
    co, si = math.cos(theta * t), math.sin(theta * t)
    return [c[0] + v[0] * co - v[1] * si, c[1] + v[1] * co + v[0] * si]


_TEX_ZERO = {
    "left",
    "right",
    "displaystyle",
    "textstyle",
    "mathrm",
    "mathbf",
    "mathit",
    "mathcal",
    "mathbb",
    "boldsymbol",
    "operatorname",
    "text",
    "textbf",
    "textit",
    "big",
    "Big",
    "bigg",
    "Bigg",
    "limits",
    "color",
}
_TEX_SPACE = {",": 0.17, ";": 0.28, ":": 0.22, "quad": 1.0, "qquad": 2.0, "!": -0.17, " ": 0.25}


def tex_extent(value):
    """Estimated (width, height) of TeX in em. Deliberately simple."""
    pos = 0
    s = value

    def group():
        nonlocal pos
        if pos < len(s) and s[pos] == "{":
            depth, start = 1, pos + 1
            pos += 1
            while pos < len(s) and depth:
                depth += {"{": 1, "}": -1}.get(s[pos], 0)
                pos += 1
            return measure(s[start : pos - 1])
        return atom()

    def atom():
        nonlocal pos
        if pos >= len(s):
            return 0.0, 1.0
        ch = s[pos]
        if ch == "\\":
            m = re.match(r"\\([A-Za-z]+|.)", s[pos:])
            name = m.group(1)
            pos += m.end()
            if name in ("frac", "dfrac", "tfrac", "binom"):
                (w1, h1), (w2, h2) = group(), group()
                return max(w1, w2) + 0.2, h1 + h2 + 0.2
            if name == "sqrt":
                if pos < len(s) and s[pos] == "[":
                    pos = s.find("]", pos) + 1 or len(s)
                w, h = group()
                return w + 0.8, h + 0.15
            if name in _TEX_ZERO:
                return (0.0, 1.0)
            if name in _TEX_SPACE:
                return _TEX_SPACE[name], 1.0
            if name in ("sum", "prod", "int", "oint", "bigcup", "bigcap"):
                return 1.1, 1.6
            return 0.9, 1.0
        pos += 1
        if ch in "{}":
            return 0.0, 1.0
        if ch in " &":
            return 0.0, 1.0
        if ch in "^_":
            w, h = group()
            return w * 0.65, 1.0 + h * 0.35
        return (0.62 if ch.isalnum() else 0.78), 1.0

    def measure(text):
        nonlocal pos, s
        saved = (pos, s)
        s, pos = text, 0
        w, h = 0.0, 1.0
        while pos < len(s):
            dw, dh = group() if s[pos] == "{" else atom()
            w += dw
            h = max(h, dh)
        pos, s = saved
        return w, h

    return measure(value)


# --------------------------------------------------------------------------
# The interpreter
# --------------------------------------------------------------------------


def _decimal(value, places=2):
    """Mirror JS toFixed on the exact input double, including ties."""
    from decimal import Decimal, ROUND_HALF_UP, localcontext

    if type(places) is not int or not 0 <= places <= 20 or not abs(value) < 1e21:
        raise ValueError("Invalid decimal")
    with localcontext() as context:
        context.prec = 50
        number = Decimal.from_float(float(value or 0))
        return format(number.quantize(Decimal(1).scaleb(-places), rounding=ROUND_HALF_UP), "f")


def _brace(a, b, *, buff=10, depth=14, direction=None, color="ink", width=2.5):
    length = math.dist(a, b)
    if not length:
        raise ValueError("Coincident brace endpoints")
    dx, dy = ((v - u) / length for u, v in zip(a, b))
    sign = -1 if direction and dx * direction[1] - dy * direction[0] < 0 else 1
    r, h = min(length / 5, depth / 2), length / 2

    def p(x, y):
        v = sign * (buff + depth * y)
        return [a[0] + (dx * x - dy * v), a[1] + (dy * x + dx * v)]

    points = [p(0, 0), p(r, 0.5), p(h - r, 0.5), p(h, 1), p(h + r, 0.5), p(length - r, 0.5), p(length, 0)]
    return dict(kind="path", points=points, color=color, width=width)


def _bars(
    values, *, at=(480, 250), width=600, height=300, names=None, colors=("cyan", "amber", "violet"), range=None
):
    n = len(values)
    if not 0 < n <= 256 or not colors or names is not None and len(names) != n:
        raise ValueError("Invalid chart")
    x, y = at
    low, high = min(*values, 0), max(*values, 0)
    lo, hi = range or (low, high or (0 if low else 1))
    if not (
        lo <= low
        and hi >= high
        and lo < hi
        and width > 0
        and height > 0
        and all(map(math.isfinite, [*values, x, y, width, height, lo, hi]))
    ):
        raise ValueError("Invalid chart")
    dx, left, bottom, k = width / n, x - width / 2, y + height / 2, height / (hi - lo)
    base = bottom + lo * k
    items = [dict(kind="path", points=[[left, base], [left + width, base]], color="muted")]
    for i, v in enumerate(values):
        c, mid = colors[i % len(colors)], left + dx * (i + 0.5)
        a, b, h = mid - 0.36 * dx, mid + 0.36 * dx, base - v * k
        if v:
            items.append(
                dict(
                    kind="path",
                    points=[[a, base], [a, h], [b, h], [b, base]],
                    closed=True,
                    color=c,
                    fill=c,
                    fillOpacity=0.45,
                )
            )
        if names is not None:
            items.append(dict(kind="text", value=names[i], at=[mid, bottom + 26], size=20))
    return items


def _code(source, *, at=(130, 100), size=22, color="ink", focus=()):
    x, y = at
    lines = source.replace("\r\n", "\n").split("\n")
    if len(lines) > 2048:
        raise ValueError("Too many lines")
    items = []
    for i, line in enumerate(lines):
        s = line.replace("\t", "    ")
        body = s.lstrip()
        pos = [x + 0.61 * size * (len(s) - len(body)), y + 1.65 * size * i]
        items.append(
            dict(kind="text", value=body or "\u200b", at=pos, align="left", size=size, color=color, family="mono")
        )
    for cue in focus:
        effect = dict(cue, kind="indicate")
        line = effect.pop("line")
        if not 1 <= line <= len(lines):
            raise ValueError("Invalid line number")
        items[line - 1].setdefault("effects", []).append(effect)
    return items


def _boolean(name, left, right, *, charge=None, **style):
    """Split, classify and trace oriented edges with the same tolerance as TypeScript."""

    def cross(a, b):
        return a[0] * b[1] - a[1] * b[0]

    def delta(a, b):
        return a[0] - b[0], a[1] - b[1]

    def edges(parts):
        if isinstance(parts, dict):
            parts = [parts]
        elif parts and not isinstance(parts[0], dict):
            parts = [{"points": parts}]
        outlines = [p for p in parts if p.get("width") != 0]
        for part in outlines or parts:
            v = part["points"]
            if not 3 <= len(v) <= 2048:
                raise ValueError("Expected polygon")
            for i, a in enumerate(v):
                b = v[(i + 1) % len(v)]
                if len(a) != 2 or not all(map(math.isfinite, a)):
                    raise ValueError("Invalid point")
                if math.dist(a, b) > 1e-8:
                    yield a, b, delta(b, a), [0.0, 1.0]

    a, b = list(edges(left)), list(edges(right))
    n = len(a) + len(b)
    if n > 2048:
        raise ValueError("Too many edges")
    budget = 12000000

    def cut(p, t):
        nonlocal budget
        if 0 < t < 1:
            budget -= n
            if budget < 0:
                raise ValueError("Excessive intersections")
            p[3].append(t)

    def project(p, point):
        x, y = delta(point, p[0])
        u, v = p[2]
        cut(p, (x * u + y * v) / (u * u + v * v))

    if charge:
        charge(n * n)
    for p in a:
        for q in b:
            d, det = delta(q[0], p[0]), cross(p[2], q[2])
            if abs(det) > 1e-10:
                t, s = cross(d, q[2]) / det, cross(d, p[2]) / det
                if -1e-10 <= t <= 1 + 1e-10 and -1e-10 <= s <= 1 + 1e-10:
                    cut(p, t)
                    cut(q, s)
            elif abs(cross(d, p[2])) < 1e-10:
                project(p, q[0])
                project(p, q[1])
                project(q, p[0])
                project(q, p[1])

    def inside(x, y, parts):
        hit = False
        for (u, v), (w, z), _, _ in parts:
            if (v > y) != (z > y) and x < u + (w - u) * (y - v) / (z - v):
                hit = not hit
        return hit

    def choose(x, y):
        left, right = inside(x, y, a), inside(x, y, b)
        return {
            "Union": left or right,
            "Intersection": left and right,
            "Difference": left and not right,
            "Exclusion": left != right,
        }[name]

    def key(p):
        return tuple(math.floor(x * 1e7 + 0.5) for x in p)

    if charge:
        charge(12000000 - budget)
    vertices, links = {}, {}
    for (x, y), _, (u, v), cuts in a + b:
        k = 1e-7 / math.hypot(u, v)
        dx, dy = -v * k, u * k
        coords = [[x + u * t, y + v * t] for t in sorted(cuts)]
        for p, q in zip(coords, coords[1:]):
            if key(p) == key(q):
                continue
            h, j = (p[0] + (q[0] - p[0]) * 0.5), (p[1] + (q[1] - p[1]) * 0.5)
            take = choose(h + dx, j + dy)
            if take == choose(h - dx, j - dy):
                continue
            if not take:
                p, q = q, p
            vertices[key(p)] = p
            links.setdefault(key(p), {})[key(q)] = q

    rings, hole = [], False
    while links:
        start = index = next(iter(links))
        ring = []
        while True:
            if index not in links:
                raise ValueError("Open Boolean contour")
            choices = links[index]
            if ring and len(choices) > 1:

                def angle(q):
                    x, y = delta(q, ring[-1])
                    return math.atan2(y, x)

                prev = angle(ring[-2] if len(ring) > 1 else vertices[start])
                p = min(choices.values(), key=lambda q: (prev - angle(q)) % math.tau)
            else:
                p = next(iter(choices.values()))
            ring.append(p)
            del choices[key(p)]
            if not choices:
                del links[index]
            index = key(p)
            if index == start:
                break
        if len(ring) >= 3:
            hole |= math.fsum(cross(p, q) for p, q in zip(ring, ring[1:] + ring[:1])) < 0
            rings.append(ring)
    props = dict(style, kind="path", closed=True)
    items = []
    if style.get("fill") and hole:
        pts = [p for r in rings for p in [*r, r[0], rings[0][0]]]
        items.append(dict(props, width=0, points=pts))
        if style.get("width") == 0:
            return items
        del props["fill"]
    return items + [dict(props, points=r) for r in rings]


class Translator:
    def __init__(self, source, scene_name=None):
        self.source = source
        self.scene_name = scene_name
        self.diag = Diagnostics()
        self.steps = 0
        self.depth = 0
        self.time = 0.0
        self.order = []  # leaf mobs in the order they first appear
        self.focus = []
        self.trackers = []
        self.redraws = []
        self.camera = Camera()
        self.loupe = None
        self.zoom_camera, self.zoom_display = Camera(), Camera()
        self.zoom_display.center = list(unscreen([790, 150]))[:2]
        self.zoom_display.width = 224 / UNIT
        self.zoom_camera.width = self.zoom_display.width / 3
        self.sample_serial = None
        self.sampling = None  # time at which trackers report sampled values
        self.reads = None  # dependency recorder while sampling a redraw
        self.names = {}
        self.self_attrs = {}
        self.methods = {}
        self.globals = dict(CONSTANTS)
        self.globals.update(self._builtins())

    # ---------------------------------------------------------------- utils
    def tick(self, node):
        self.steps += 1
        if self.steps > STEP_BUDGET:
            raise Problem(node, "E-budget", f"evaluation budget of {STEP_BUDGET:,} steps exceeded", "Reduce loop sizes or sampling density.")

    def charge(self, amount, node):
        """Count allocations against the step budget (lists, strings, samples)."""
        self.steps += amount
        if amount > MAX_SEQ:
            raise Problem(node, "E-budget", f"sequence of {amount} elements exceeds {MAX_SEQ}")
        if self.steps > STEP_BUDGET:
            raise Problem(node, "E-budget", f"evaluation budget of {STEP_BUDGET:,} steps exceeded", "Reduce loop sizes or sampling density.")

    def warn(self, node, code, message, hint=None):
        self.diag.add("warning", node, code, message, hint)

    def info(self, node, code, message, hint=None):
        self.diag.add("info", node, code, message, hint)

    def num(self, v, node, what="number"):
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
            raise Problem(node, "E-type", f"expected a finite {what}, got {type(v).__name__}")
        return v

    def point(self, v, node):
        """A Manim point (units) from a vector, list or mobject."""
        if isinstance(v, Mob):
            return self.center(v)
        if isinstance(v, (list, tuple)) and 2 <= len(v) <= 3:
            return vec(*(self.num(x, node, "coordinate") for x in v), *([0] * (3 - len(v))))
        raise Problem(node, "E-type", "expected a point (a vector like UP*2 or [x, y, z]) or a mobject")

    def color(self, v, node):
        if isinstance(v, str):
            if re.fullmatch(r"#[0-9a-fA-F]{6}", v):
                return v.upper()
            if re.fullmatch(r"#[0-9a-fA-F]{3}", v):
                return "#" + "".join(c * 2 for c in v[1:]).upper()
            if v in ("ink", "paper", "muted", "cyan", "amber", "emerald", "coral", "violet", "minor", "major"):
                return v
            if v.upper() in COLORS:
                return COLORS[v.upper()]
        raise Problem(node, "E-color", f"unsupported color {v!r}", "Use a Manim color constant (BLUE, RED_C, ...) or a '#RRGGBB' string.")

    # --------------------------------------------------------- statements
    def run(self, body, env):
        for stmt in body:
            try:
                self.stmt(stmt, env)
            except (Return, KeyboardInterrupt):
                raise
            except Problem as p:
                self.diag.add("error", p.node or stmt, p.code, p.message, p.hint, line=getattr(p.node, "lineno", None) or stmt.lineno)
                for target in getattr(stmt, "targets", []) or ([stmt.target] if isinstance(stmt, (ast.AnnAssign, ast.AugAssign)) else []):
                    for name in ast.walk(target):
                        if isinstance(name, ast.Name):
                            env[name.id] = Poison(name.id, stmt.lineno)
            except RecursionError:
                self.diag.add("error", stmt, "E-depth", "nesting too deep to translate")
            except (ArithmeticError, ValueError, TypeError, IndexError, KeyError, AttributeError) as e:
                self.diag.add("error", stmt, "E-eval", f"could not evaluate: {e}")

    def stmt(self, s, env):
        self.tick(s)
        if isinstance(s, ast.Expr):
            if isinstance(s.value, ast.Constant) and isinstance(s.value.value, str):
                return
            self.ev(s.value, env)
        elif isinstance(s, ast.Assign):
            value = self.ev(s.value, env)
            for t in s.targets:
                self.assign(t, value, env)
        elif isinstance(s, ast.AnnAssign):
            if s.value is not None:
                self.assign(s.target, self.ev(s.value, env), env)
        elif isinstance(s, ast.AugAssign):
            cur = self.ev(ast.Name(id=s.target.id, ctx=ast.Load(), lineno=s.lineno, col_offset=s.col_offset), env) if isinstance(s.target, ast.Name) else self.ev(s.target, env)
            self.assign(s.target, self.binop(s.op, cur, self.ev(s.value, env), s), env)
        elif isinstance(s, ast.For):
            seq = self.iterate(self.ev(s.iter, env), s.iter)
            if len(seq) > MAX_LOOP:
                raise Problem(s, "E-budget", f"loop of {len(seq)} iterations exceeds {MAX_LOOP}")
            for v in seq:
                self.assign(s.target, v, env)
                self.run(s.body, env)
            if s.orelse:
                self.run(s.orelse, env)
        elif isinstance(s, ast.If):
            self.run(s.body if self.truth(self.ev(s.test, env)) else s.orelse, env)
        elif isinstance(s, ast.FunctionDef):
            if s.decorator_list:
                raise Problem(s, "E-unsupported-syntax", "decorated functions are not supported")
            env[s.name] = self.closure(s, env)
        elif isinstance(s, ast.Return):
            raise Return(self.ev(s.value, env) if s.value is not None else None)
        elif isinstance(s, ast.Pass):
            return
        elif isinstance(s, (ast.Import, ast.ImportFrom)):
            self.info(s, "I-import", "imports inside construct are ignored; nothing is imported")
        else:
            raise Problem(
                s,
                "E-unsupported-statement",
                f"`{type(s).__name__}` statements are not translated",
                "Use assignments, for-loops over range or lists, if, def and self.play/wait/add/remove.",
            )

    def closure(self, node, env):
        a = node.args
        if a.vararg or a.kwarg or a.kwonlyargs or a.posonlyargs:
            raise Problem(node, "E-unsupported-syntax", "*args, **kwargs and keyword-only parameters are not supported")
        defaults = [self.ev(d, env) for d in a.defaults]
        params = [p.arg for p in a.args]
        is_lambda = isinstance(node, ast.Lambda)
        return Closure(params, node.body, env, getattr(node, "name", "<lambda>"), node, is_lambda, defaults)

    def assign(self, target, value, env):
        if isinstance(target, ast.Name):
            env[target.id] = value
            if isinstance(value, Mob) and value.name is None:
                value.name = target.id
            if isinstance(value, Mob) and value.kind == "redraw":
                value.extra.setdefault("label", target.id)
        elif isinstance(target, (ast.Tuple, ast.List)):
            seq = self.iterate(value, target)
            if len(seq) != len(target.elts):
                raise Problem(target, "E-type", f"cannot unpack {len(seq)} values into {len(target.elts)} names")
            for t, v in zip(target.elts, seq):
                self.assign(t, v, env)
        elif isinstance(target, ast.Attribute) and isinstance(target.value, ast.Name) and target.value.id == "self":
            if self.sampling is not None:
                raise Problem(target,"E-updater","Cannot mutate scene in a redraw")
            self.self_attrs[target.attr] = value
            if isinstance(value, Mob) and value.name is None:
                value.name = target.attr
        elif isinstance(target, ast.Attribute) and isinstance(target.value, ast.Name) and target.value.id == "config":
            self.info(target, "I-config", f"config.{target.attr} is ignored; Lyranim themes set the palette")
        else:
            raise Problem(target, "E-unsupported-syntax", f"cannot assign to `{ast.unparse(target)}`")

    def call_closure(self, c, args, kwargs, node):
        if self.depth >= MAX_DEPTH:
            raise Problem(node, "E-depth", f"call depth exceeds {MAX_DEPTH}")
        local = {}
        params = list(c.params)
        n_def = len(c.defaults)
        if len(args) > len(params):
            raise Problem(node, "E-type", f"{c.name}() takes {len(params)} arguments, got {len(args)}")
        for i, p in enumerate(params):
            if i < len(args):
                local[p] = args[i]
            elif p in kwargs:
                local[p] = kwargs.pop(p)
            elif i >= len(params) - n_def:
                local[p] = c.defaults[i - (len(params) - n_def)]
            else:
                raise Problem(node, "E-type", f"{c.name}() missing argument {p!r}")
        if kwargs:
            raise Problem(node, "E-type", f"{c.name}() got unexpected keywords {sorted(kwargs)}")
        env = ChainEnv(local, c.env)
        self.depth += 1
        try:
            if c.is_lambda:
                return self.ev(c.body, env)
            try:
                self.run(c.body, env)
            except Return as r:
                return r.value
            return None
        finally:
            self.depth -= 1

    # -------------------------------------------------------- expressions
    def truth(self, v):
        if isinstance(v, (Mob, Closure, Tracker)):
            return True
        return bool(v)

    def iterate(self, v, node):
        if isinstance(v, Mob) and not v.leaf:
            return list(v.children)
        if isinstance(v, (list, tuple, str)):
            return list(v)
        if isinstance(v, dict):
            return list(v)
        raise Problem(node, "E-type", f"cannot iterate over {type(v).__name__}")

    def ev(self, n, env):
        self.tick(n)
        if isinstance(n, ast.Constant):
            if isinstance(n.value, (int, float, str, bool)) or n.value is None:
                return n.value
            raise Problem(n, "E-unsupported-syntax", f"unsupported literal {n.value!r}")
        if isinstance(n, ast.Name):
            return self.lookup(n.id, env, n)
        if isinstance(n, (ast.List, ast.Tuple)):
            out = []
            for e in n.elts:
                if isinstance(e, ast.Starred):
                    out.extend(self.iterate(self.ev(e.value, env), e))
                else:
                    out.append(self.ev(e, env))
            self.cap(len(out), n)
            return out
        if isinstance(n, ast.Dict):
            if any(k is None for k in n.keys):
                raise Problem(n, "E-unsupported-syntax", "dictionary unpacking is not supported")
            return {self.ev(k, env): self.ev(v, env) for k, v in zip(n.keys, n.values)}
        if isinstance(n, ast.UnaryOp):
            v = self.ev(n.operand, env)
            if isinstance(n.op, ast.Not):
                return not self.truth(v)
            if isinstance(n.op, ast.USub):
                return Vec(-x for x in v) if isinstance(v, Vec) else -self.num(v, n)
            if isinstance(n.op, ast.UAdd):
                return v
            raise Problem(n, "E-unsupported-syntax", "bitwise inversion is not supported")
        if isinstance(n, ast.BinOp):
            return self.binop(n.op, self.ev(n.left, env), self.ev(n.right, env), n)
        if isinstance(n, ast.BoolOp):
            v = None
            for e in n.values:
                v = self.ev(e, env)
                if isinstance(n.op, ast.And) and not self.truth(v):
                    return v
                if isinstance(n.op, ast.Or) and self.truth(v):
                    return v
            return v
        if isinstance(n, ast.Compare):
            left = self.ev(n.left, env)
            for op, right_node in zip(n.ops, n.comparators):
                right = self.ev(right_node, env)
                if not self.compare(op, left, right, n):
                    return False
                left = right
            return True
        if isinstance(n, ast.IfExp):
            return self.ev(n.body if self.truth(self.ev(n.test, env)) else n.orelse, env)
        if isinstance(n, ast.Lambda):
            return self.closure(n, env)
        if isinstance(n, ast.JoinedStr):
            parts = []
            for v in n.values:
                if isinstance(v, ast.Constant):
                    parts.append(v.value)
                else:
                    val = self.ev(v.value, env)
                    spec = ast.unparse(v.format_spec)[2:-1] if v.format_spec else ""
                    if not re.fullmatch(r"[<>^=+\- 0-9.,_%a-zA-Z]{0,20}", spec or "") or any(int(d) > 100 for d in re.findall(r"\d+", spec)):
                        raise Problem(v, "E-unsupported-syntax", "unsupported format specification (width and precision are limited to 100)")
                    if not scalar(val) and not isinstance(val, Vec):
                        raise Problem(v, "E-type", "f-string fields must be numbers or strings")
                    parts.append(format(val, spec) if isinstance(val, (int, float, str)) else str(val))
            return "".join(parts)
        if isinstance(n, ast.Subscript):
            return self.subscript(self.ev(n.value, env), n.slice, env, n)
        if isinstance(n, ast.Attribute):
            return self.attribute(self.ev(n.value, env), n.attr, n)
        if isinstance(n, (ast.ListComp, ast.GeneratorExp)):
            return self.comprehension(n, env)
        if isinstance(n, ast.Call):
            return self.call(n, env)
        if isinstance(n, ast.Starred):
            raise Problem(n, "E-unsupported-syntax", "starred expression outside a call or list")
        raise Problem(n, "E-unsupported-syntax", f"`{type(n).__name__}` expressions are not translated: {ast.unparse(n)[:60]}")

    def cap(self, size, node):
        if size > MAX_SEQ:
            raise Problem(node, "E-budget", f"sequence of {size} elements exceeds {MAX_SEQ}")

    def lookup(self, name, env, node):
        if name in env:
            v = env[name]
        elif name in self.globals:
            v = self.globals[name]
        else:
            hint = None
            if name in ("random", "np.random"):
                hint = "Random values are not reproducible in a tape. Use fixed numbers."
            raise Problem(node, "E-undefined-name", f"name `{name}` is not defined or not supported", hint)
        if isinstance(v, Poison):
            raise Problem(node, "E-skipped-dependency", f"`{name}` is unavailable because its definition on line {v.line} could not be translated")
        return v

    def comprehension(self, n, env):
        if len(n.generators) != 1 or n.generators[0].is_async:
            raise Problem(n, "E-unsupported-syntax", "only single-loop comprehensions are supported")
        g = n.generators[0]
        seq = self.iterate(self.ev(g.iter, env), g.iter)
        self.cap(len(seq), n)
        local = ChainEnv({}, env)
        out = []
        for v in seq:
            self.assign(g.target, v, local)
            if all(self.truth(self.ev(c, local)) for c in g.ifs):
                out.append(self.ev(n.elt, local))
        return out

    def subscript(self, value, sl, env, node):
        if isinstance(sl, ast.Slice):
            parts = [None if x is None else self.ev(x, env) for x in (sl.lower, sl.upper, sl.step)]
            if isinstance(value, Mob) and not value.leaf:
                return self.group(value.children[slice(*parts)], node)
            if isinstance(value, (list, tuple, str)):
                out = value[slice(*parts)]
                self.charge(len(out), node)
                return Vec(out) if isinstance(value, Vec) else out
        else:
            key = self.ev(sl, env)
            if isinstance(value, Mob):
                if value.leaf:
                    raise Problem(
                        node,
                        "E-submobject",
                        f"indexing into {value.kind} submobjects is not supported",
                        "Lyranim animates whole formulas. Split terms with {{ }} and use TransformMatchingTex, or Scene.cancel for strikes.",
                    )
                return value.children[key]
            if isinstance(value, (list, tuple, str, dict)):
                return value[key]
        raise Problem(node, "E-type", f"cannot index {type(value).__name__}")

    def compare(self, op, a, b, node):
        if not isinstance(op, (ast.Is, ast.IsNot)):
            try:
                if isinstance(op, (ast.In, ast.NotIn)):
                    flat(a, "comparison")
                    if isinstance(b, (list, tuple)):
                        flat(b, "membership test")
                else:
                    flat(a, "comparison") if not isinstance(a, (Mob, Tracker, Vec)) else None
                    flat(b, "comparison") if not isinstance(b, (Mob, Tracker, Vec)) else None
            except ValueError as e:
                raise Problem(node, "E-type", str(e))
        ops = {
            ast.Eq: lambda: a == b,
            ast.NotEq: lambda: a != b,
            ast.Lt: lambda: a < b,
            ast.LtE: lambda: a <= b,
            ast.Gt: lambda: a > b,
            ast.GtE: lambda: a >= b,
            ast.Is: lambda: a is b,
            ast.IsNot: lambda: a is not b,
            ast.In: lambda: a in b,
            ast.NotIn: lambda: a not in b,
        }
        try:
            return ops[type(op)]()
        except TypeError as e:
            raise Problem(node, "E-type", str(e))

    def binop(self, op, a, b, node):
        if isinstance(a, Vec) or isinstance(b, Vec):
            if isinstance(a, list) and not isinstance(a, Vec):
                a = Vec(a)
            if isinstance(b, list) and not isinstance(b, Vec):
                b = Vec(b)
            fn = self.arith(op, node)
            if isinstance(a, Vec) and isinstance(b, Vec):
                if len(a) != len(b):
                    raise Problem(node, "E-type", "vector lengths differ")
                return Vec(fn(x, y) for x, y in zip(a, b))
            if isinstance(a, Vec):
                return Vec(fn(x, self.num(b, node)) for x in a)
            return Vec(fn(self.num(a, node), y) for y in b)
        if isinstance(a, str) or isinstance(b, str):
            if isinstance(op, ast.Add) and isinstance(a, str) and isinstance(b, str):
                if len(a) + len(b) > MAX_BYTES:
                    raise Problem(node, "E-budget", "string too long")
                return a + b
            if isinstance(op, ast.Mult):
                s, k = (a, b) if isinstance(a, str) else (b, a)
                if not isinstance(k, int) or len(s) * max(k, 0) > MAX_BYTES:
                    raise Problem(node, "E-budget", "string repetition too long")
                return s * k
            raise Problem(node, "E-type", "unsupported string operation", "Use an f-string such as f\"{x:.2f}\".")
        if isinstance(a, list) and isinstance(b, list) and isinstance(op, ast.Add):
            self.cap(len(a) + len(b), node)
            self.charge(len(a) + len(b), node)
            return a + b
        return self.arith(op, node)(self.num(a, node), self.num(b, node))

    def arith(self, op, node):
        def power(x, y):
            if isinstance(x, int) and isinstance(y, int) and (abs(y) > 4096 or abs(x) > 2**64):
                raise Problem(node, "E-budget", "integer power too large")
            r = x**y
            if isinstance(r, complex):
                raise Problem(node, "E-type", "complex results are not supported")
            return r

        def guard(r):
            if isinstance(r, int) and abs(r) > 2**1024:
                raise Problem(node, "E-budget", "integer too large")
            if isinstance(r, float) and not math.isfinite(r):
                raise Problem(node, "E-type", "non-finite arithmetic result")
            return r

        table = {
            ast.Add: lambda x, y: x + y,
            ast.Sub: lambda x, y: x - y,
            ast.Mult: lambda x, y: x * y,
            ast.Div: lambda x, y: x / y,
            ast.FloorDiv: lambda x, y: x // y,
            ast.Mod: lambda x, y: x % y,
            ast.Pow: power,
        }
        if type(op) not in table:
            raise Problem(node, "E-unsupported-syntax", f"operator {type(op).__name__} is not supported")
        f = table[type(op)]
        return lambda x, y: guard(f(x, y))

    def attribute(self, value, attr, node):
        if isinstance(value, Namespace):
            if attr in value.members:
                return value.members[attr]
            raise Problem(node, "E-unsupported-call", f"{value.name}.{attr} is not supported")
        if isinstance(value, SelfRef):
            if attr == "zoomed_camera":
                return Namespace(attr, {"frame": self.zoom_camera})
            if attr == "zoomed_display":
                return self.zoom_display
            if attr == "camera":
                return CameraRef()
            if attr in self.self_attrs:
                return self.self_attrs[attr]
            if attr in self.methods:
                return Bound(value, attr)
            if attr in ("play", "wait", "add", "remove", "next_section", "clear", "bring_to_front", "bring_to_back", "add_foreground_mobject", "add_foreground_mobjects", "pause", "add_sound", "renderer", "wait_until", "activate_zooming", "apply_matrix", "add_vector", "add_transformable_mobject", "add_moving_mobject"):
                return Bound(value, attr)
            raise Problem(node, "E-unsupported-call", f"self.{attr} is not supported")
        if isinstance(value, CameraRef):
            if attr == "frame":
                return self.camera
            raise Problem(node, "E-unsupported-call", f"self.camera.{attr} is not supported", "Use self.camera.frame in a MovingCameraScene.")
        if isinstance(value, (Mob, Tracker, Camera)):
            if isinstance(value, Camera) and attr == "width":
                return value.width
            if attr == "animate":
                return Proxy(value, node)
            if isinstance(value, Mob) and value.extra.get("code") and attr in ("code", "code_lines"):
                return value
            if isinstance(value, Mob) and attr in ("width", "height"):
                x0, y0, x1, y1 = self.bounds(value)
                return (x1 - x0) / UNIT if attr == "width" else (y1 - y0) / UNIT
            return Bound(value, attr)
        if isinstance(value, Proxy):
            return Bound(value, attr)
        if isinstance(value, Vec) and attr in ("T", "tolist"):
            return value if attr == "T" else Builtin("tolist", lambda: list(value))
        raise Problem(node, "E-unsupported-call", f"attribute `.{attr}` of {type(value).__name__} is not supported")

    def call(self, n, env):
        args = []
        for a in n.args:
            if isinstance(a, ast.Starred):
                args.extend(self.iterate(self.ev(a.value, env), a))
            else:
                args.append(self.ev(a, env))
        kwargs = {}
        for k in n.keywords:
            if k.arg is None:
                v = self.ev(k.value, env)
                if not isinstance(v, dict):
                    raise Problem(n, "E-unsupported-syntax", "** needs a dictionary")
                kwargs.update(v)
            else:
                kwargs[k.arg] = self.ev(k.value, env)
        fn = self.ev(n.func, env)
        return self.invoke(fn, args, kwargs, n)

    def invoke(self, fn, args, kwargs, n):
        if isinstance(fn, Builtin):
            if not fn.name.startswith("py:"):
                return fn.fn(n, args, kwargs)
            out = fn.fn(*args, **kwargs)
            if isinstance(out, (list, tuple, str)):
                self.charge(len(out), n)
            return out
        if isinstance(fn, Closure):
            return self.call_closure(fn, args, dict(kwargs), n)
        if isinstance(fn, Bound):
            return self.method(fn.obj, fn.name, args, kwargs, n)
        raise Problem(n, "E-unsupported-call", f"`{ast.unparse(n.func)[:60]}` is not a supported call")

    # ----------------------------------------------------- builtin tables
    def _builtins(self):
        b = {}

        def py(name, fn):
            b[name] = Builtin("py:" + name, fn)

        def ctor(name):
            b[name] = Builtin(name, lambda n, a, k, name=name: self.construct(name, a, k, n))

        def safe_range(*a):
            r = range(*a)
            if len(r) > MAX_SEQ:
                raise ValueError(f"range of {len(r)} elements exceeds {MAX_SEQ}")
            return list(r)

        def numeric_sum(x, start=0):
            values = list(x.children) if isinstance(x, Mob) else list(x)
            if not all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in values + [start]):
                raise ValueError("sum() is supported for numbers only")
            return sum(values, start)

        def bounded_int(x, *base):
            if isinstance(x, str) and len(x) > 1000:
                raise ValueError("int() of a string longer than 1000 characters")
            return int(x, *base)

        py("range", safe_range)
        py("len", lambda x: len(x.children) if isinstance(x, Mob) else len(x))
        py("abs", abs)
        py("min", lambda *a, **k: min(numbers(a[0] if len(a) == 1 else a, "min()"), **k))
        py("max", lambda *a, **k: max(numbers(a[0] if len(a) == 1 else a, "max()"), **k))
        py("round", round)
        py("int", bounded_int)
        py("float", float)
        py("str", lambda x="": str(flat(x, "str()")))
        py("bool", bool)
        py("sum", numeric_sum)
        py("list", lambda x=(): list(x.children) if isinstance(x, Mob) else list(x))
        py("tuple", lambda x=(): list(x))
        py("reversed", lambda x: list(reversed(x.children if isinstance(x, Mob) else x)))
        py("enumerate", lambda x, start=0: [[i + start, v] for i, v in enumerate(x.children if isinstance(x, Mob) else x)])
        py("zip", lambda *xs: [list(t) for t in zip(*[x.children if isinstance(x, Mob) else x for x in xs])])
        py("sorted", lambda x, reverse=False: sorted(numbers(x, "sorted()"), reverse=reverse))

        fns = {
            "sin": math.sin,
            "cos": math.cos,
            "tan": math.tan,
            "exp": math.exp,
            "sqrt": math.sqrt,
            "log": math.log,
            "log10": math.log10,
            "log2": math.log2,
            "arctan": math.atan,
            "arcsin": math.asin,
            "arccos": math.acos,
            "atan": math.atan,
            "asin": math.asin,
            "acos": math.acos,
            "arctan2": math.atan2,
            "atan2": math.atan2,
            "sinh": math.sinh,
            "cosh": math.cosh,
            "tanh": math.tanh,
            "floor": math.floor,
            "ceil": math.ceil,
            "hypot": math.hypot,
            "radians": math.radians,
            "degrees": math.degrees,
            "factorial": lambda x: math.factorial(x) if x <= 170 else (_ for _ in ()).throw(ValueError("factorial too large")),
            "gamma": math.gamma,
            "erf": math.erf,
            "pi": math.pi,
            "e": math.e,
            "tau": math.tau,
            "inf": math.inf,
        }

        def ns_fn(name, f):
            if not callable(f):
                return f

            def call(*xs, **kw):
                if kw:
                    raise ValueError(f"{name}() keywords are not supported")
                if len(xs) == 1 and isinstance(xs[0], (list, tuple)):
                    return Vec(f(x) for x in xs[0])
                return f(*xs)

            return Builtin("py:" + name, call)

        members = {k: ns_fn(k, f) for k, f in fns.items()}
        members.update(
            {
                "array": Builtin("py:array", lambda x, *a, **k: Vec(float(v) for v in x)),
                "linspace": Builtin("py:linspace", lambda a, c, n=50: [a + (c - a) * i / (n - 1) for i in range(int(n))] if 2 <= n <= MAX_SEQ else [a]),
                "arange": Builtin("py:arange", lambda a, c=None, s=1: safe_range_float(a, c, s)),
                "dot": Builtin("py:dot", lambda x, y: sum(p * q for p, q in zip(x, y))),
                "cross": Builtin("py:cross", lambda x, y: vec(x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0])),
                "abs": Builtin("py:abs", lambda x: Vec(abs(v) for v in x) if isinstance(x, (list, tuple)) else abs(x)),
                "sign": Builtin("py:sign", lambda x: (x > 0) - (x < 0)),
                "clip": Builtin("py:clip", lambda x, lo, hi: min(max(x, lo), hi)),
            }
        )
        members["linalg"] = Namespace("np.linalg", {"norm": Builtin("py:norm", lambda x: math.sqrt(sum(v * v for v in x)))})
        b["np"] = Namespace("np", members)
        b["numpy"] = b["np"]
        b["math"] = Namespace("math", {k: ns_fn(k, f) for k, f in fns.items()})
        b["config"] = Namespace(
            "config",
            {
                "frame_width": 2 * FRAME_X,
                "frame_height": 2 * FRAME_Y,
                "frame_x_radius": FRAME_X,
                "frame_y_radius": FRAME_Y,
                "pixel_width": 1920,
                "pixel_height": 1080,
            },
        )
        b["interpolate"] = Builtin("py:interpolate", lambda a, c, t: self_interp(a, c, t))
        b["rate_functions"] = Namespace("rate_functions", {k: k for k in RATE_FUNCS})
        for name in RATE_FUNCS:
            b[name] = name
        for name in (
            "MathTex",
            "Tex",
            "Text",
            "MarkupText",
            "Paragraph",
            "Title",
            "Union", "Difference", "Intersection", "Exclusion",
            "BraceBetweenPoints", "BarChart", "Code",
            "DecimalNumber",
            "Integer",
            "Variable",
            "Dot",
            "SmallDot",
            "Circle",
            "Square",
            "Rectangle",
            "RoundedRectangle",
            "Triangle",
            "RegularPolygon",
            "Polygon",
            "Polyline",
            "Line",
            "DashedLine",
            "Arrow",
            "DoubleArrow",
            "Vector",
            "Arc",
            "Ellipse",
            "SurroundingRectangle",
            "Brace",
            "Cross",
            "VGroup",
            "Group",
            "VMobject",
            "Axes",
            "NumberPlane",
            "NumberLine",
            "ParametricFunction",
            "FunctionGraph",
            "ValueTracker",
            "always_redraw",
            "Elbow",
            "Angle",
            "RightAngle",
            "CurvedArrow",
            "Annulus",
            "Sector",
            "AnnularSector",
            "BackgroundRectangle",
        ):
            ctor(name)
        for name in list(REVEAL) + list(HIDE) + list(EMPHASIS) + list(TRANSFORMS) + [
            "MoveAlongPath",
            "Rotate",
            "Rotating",
            "ApplyMatrix",
            "ApplyFunction",
            "ApplyPointwiseFunction",
            "LaggedStart",
            "LaggedStartMap",
            "AnimationGroup",
            "Succession",
            "Wait",
            "Restore",
            "MoveToTarget",
            "ScaleInPlace",
            "FadeToColor",
            "ChangeDecimalToValue",
            "Homotopy",
        ]:
            b[name] = Builtin(name, lambda n, a, k, name=name: self.animation(name, a, k, n))
        return b

    # ------------------------------------------------------- construction
    def kw(self, kwargs, allowed, node, name):
        extra = set(kwargs) - set(allowed)
        cosmetic = {"stroke_opacity", "sheen_factor", "z_index", "background_stroke_width", "tip_length", "max_tip_length_to_length_ratio", "max_stroke_width_to_length_ratio", "tex_template", "arg_separator", "substrings_to_isolate", "tex_to_color_map", "t2c", "t2w", "t2s", "font", "weight", "slant", "line_spacing", "disable_ligatures", "should_center", "unit", "group_with_commas", "include_sign", "edge_to_fix", "corner_radius", "tip_shape", "dot_config", "numbers_to_include", "decimal_number_config", "fill_color"}
        for k in sorted(extra & cosmetic):
            self.info(node, "I-ignored-keyword", f"{name}({k}=...) is cosmetic and ignored")
        unknown = extra - cosmetic
        if unknown:
            self.warn(node, "W-ignored-keyword", f"{name}() keywords {sorted(unknown)} are not translated and were ignored")

    def style(self, item, kwargs, node, default="ink", stroke=True):
        color = kwargs.get("color", kwargs.get("stroke_color"))
        item["color"] = self.color(color, node) if color is not None else default
        if stroke and "stroke_width" in kwargs:
            item["width"] = self.num(kwargs["stroke_width"], node) * 0.75
        fill = kwargs.get("fill_color")
        if "fill_opacity" in kwargs and self.num(kwargs["fill_opacity"], node) > 0:
            item["fill"] = self.color(fill, node) if fill is not None else item["color"]
            item["fillOpacity"] = min(1, max(0, kwargs["fill_opacity"]))
        elif fill is not None and item.get("kind") == "path":
            item["fill"] = self.color(fill, node)
            item["fillOpacity"] = 0.0 if "fill_opacity" in kwargs else item.get("fillOpacity", 0.0)
            if not item["fillOpacity"]:
                del item["fill"], item["fillOpacity"]
        if "opacity" in kwargs:
            item["opacity"] = min(1, max(0, self.num(kwargs["opacity"], node)))
        return item

    def leaf(self, kind, item, node):
        m = Mob(kind, item, node=node)
        m.extra["line"] = getattr(node, "lineno", 0)
        return m

    def tex_mob(self, value, kwargs, node, kind="tex"):
        size = self.num(kwargs.get("font_size", 48), node, "font size") * TEX_SCALE
        if "scale" in kwargs:
            size *= self.num(kwargs["scale"], node)
        item = {"kind": kind, "value": value, "at": [480.0, 270.0], "size": size}
        self.style(item, kwargs, node, stroke=False)
        return self.leaf(kind, item, node)

    def path_mob(self, pts_units, kwargs, node, *, closed=False, default="ink", **extra):
        item = {"kind": "path", "points": [screen(p) for p in pts_units], "width": 3}
        if closed:
            item["closed"] = True
        item.update(extra)
        self.style(item, kwargs, node, default=default)
        if len(item["points"]) < 2:
            raise Problem(node, "E-geometry", "a path needs two or more points")
        return self.leaf("path", item, node)

    def construct(self, name, a, k, n):
        if name in ("MathTex", "Tex", "Title"):
            self.kw(k, {"color", "font_size", "fill_opacity", "opacity", "stroke_width", "include_underline", "match_underline_width_to_text", "underline_buff"}, n, name)
            parts = [x for x in a if isinstance(x, str)]
            if not parts or len(parts) != len(a):
                raise Problem(n, "E-type", f"{name}() takes TeX strings")
            text = " ".join(parts) if name == "MathTex" else "".join(parts)
            if name in ("Tex", "Title"):
                text = tex_mode(text)
            m = self.tex_mob(text, k, n)
            if name == "Title":
                self.move(m, "to_edge", [CONSTANTS["UP"]], {}, n)
            return m
        if name in ("Text", "MarkupText", "Paragraph"):
            self.kw(k, {"color", "font_size", "fill_opacity", "opacity", "stroke_width"}, n, name)
            if not a or not all(isinstance(x, str) for x in a):
                raise Problem(n, "E-type", f"{name}() takes strings")
            value = "\n".join(a) if name == "Paragraph" else "".join(a)
            if name == "MarkupText":
                value = re.sub(r"<[^>]+>", "", value)
                self.info(n, "I-markup", "MarkupText tags are stripped; the text keeps one style")
            return self.tex_mob(value, k, n, kind="text")
        if name in ("DecimalNumber", "Integer", "Variable"):
            if name == "Variable":
                raise Problem(n, "E-unsupported-call", "Variable is not supported", "Use always_redraw(lambda: MathTex(f'x = {t.get_value():.2f}')) with a ValueTracker.")
            self.kw(k, {"color", "font_size", "num_decimal_places", "number"}, n, name)
            v = self.num(a[0] if a else k.get("number", 0), n)
            places = 0 if name == "Integer" else k.get("num_decimal_places", 2)
            if not isinstance(places, int) or not 0 <= places <= 20:
                raise Problem(n, "E-type", "num_decimal_places must be an integer from 0 to 20")
            return self.tex_mob(_decimal(v, places), k, n)
        if name == "BraceBetweenPoints":
            self.kw(k, {"point_1", "point_2", "buff", "direction", "color", "stroke_width"}, n, name)
            p, q = [
                screen(self.point(a[i] if i < len(a) else k.get(key, CONSTANTS[d]), n))
                for i, (key, d) in enumerate([("point_1", "LEFT"), ("point_2", "RIGHT")])
            ]
            d = self.point(a[2] if len(a) > 2 else k.get("direction", CONSTANTS["ORIGIN"]), n)
            it = _brace(p, q, buff=self.num(k.get("buff", 0.2), n) * UNIT, direction=[d[0], -d[1]])
            m = self.leaf("path", self.style(it, k, n), n)
            m.extra["brace_dir"] = d
            return m
        if name == "BarChart":
            self.kw(k, {"values", "bar_names", "bar_colors", "x_length", "y_length", "y_range"}, n, name)
            raw = a[0] if a else k["values"]
            if not isinstance(raw, (tuple, list)) or not 1 <= len(raw) <= 256:
                raise Problem(n, "E-geometry", "Expected 1 to 256 bars")
            values = [self.num(v, n) for v in raw]
            names = k.get("bar_names", a[1] if len(a) > 1 else None)
            if names is not None and (
                not isinstance(names, (tuple, list))
                or len(names) != len(raw)
                or not all(isinstance(x, (str, int, float)) for x in names)
            ):
                raise Problem(n, "E-type", "Expected one label per bar")
            colors = [self.color(c, n) for c in k.get("bar_colors", ["cyan", "amber", "violet"])]
            limits = [self.num(v, n) for v in k.get("y_range") or ()][:2] or None
            items = _bars(
                values,
                names=None if names is None else list(map(str, names)),
                colors=colors,
                range=limits,
                width=self.num(k.get("x_length", 8), n) * UNIT,
                height=self.num(k.get("y_length", 4), n) * UNIT,
            )
            return self.group([self.leaf(q["kind"], q, n) for q in items], n)
        if name == "Code":
            source = k.get("code_string", k.get("code"))
            if not isinstance(source, str) or a or "code_file" in k or "file_name" in k:
                raise Problem(
                    n, "E-unsupported-call", "Code requires explicit code_string= text. File access is disabled."
                )
            self.kw(k, {"code_string", "code", "language", "font_size"}, n, name)
            self.charge(len(source), n)
            items = _code(source, size=self.num(k.get("font_size", 26.4), n) * TEX_SCALE)
            result = self.group([self.leaf("text", q, n) for q in items], n)
            result.extra["code"] = True
            self.place(result, "move_to", [CONSTANTS["ORIGIN"]], {}, n)
            return result
        if name in ("Union", "Intersection", "Difference", "Exclusion"):
            self.kw(k, {"stroke_color", "color", "stroke_width", "fill_color", "opacity", "fill_opacity"}, n, name)
            if len(a) < 2 or name == "Difference" and len(a) != 2 or not all(isinstance(x, Mob) for x in a):
                raise Problem(n, "E-geometry", f"{name} needs two closed shapes")

            def contours(m):
                parts = []
                vertices = 0
                for leaf in m.leaves():
                    vertices += len((leaf.item or {}).get("points", ()))
                    if vertices > 4096:
                        raise Problem(n, "E-budget", "Too many Boolean vertices")
                    parts.append(self.snapshot(leaf).item)
                if not all(p and p.get("closed") for p in parts):
                    raise Problem(n, "E-geometry", "Expected closed paths")
                return parts

            style = self.style({"kind": "path"}, k, n)
            style.pop("kind")
            parts = contours(a[0])
            for m in a[1:]:
                parts = _boolean(
                    name, parts, contours(m), charge=lambda work: self.charge((work + 7) // 8, n), **style
                )
            return self.group([self.leaf("path", p, n) for p in parts], n)
        if name in ("Dot", "SmallDot"):
            self.kw(k, {"color", "radius", "point", "fill_opacity", "stroke_width", "opacity"}, n, name)
            p = self.point(a[0] if a else k.get("point", CONSTANTS["ORIGIN"]), n)
            r = self.num(k.get("radius", 0.04 if name == "SmallDot" else 0.08), n) * UNIT
            item = {"kind": "dot", "at": screen(p), "radius": r}
            self.style(item, k, n, stroke=False)
            item.pop("fill", None), item.pop("fillOpacity", None)
            return self.leaf("dot", item, n)
        if name == "Circle":
            self.kw(k, {"color", "radius", "stroke_width", "fill_opacity", "fill_color", "stroke_color", "opacity", "arc_center"}, n, name)
            r = self.num(k.get("radius", a[0] if a else 1), n)
            c = self.point(k.get("arc_center", CONSTANTS["ORIGIN"]), n)
            pts = [(c[0] + r * math.cos(i * math.tau / 96), c[1] + r * math.sin(i * math.tau / 96)) for i in range(96)]
            return self.path_mob(pts, k, n, closed=True, default="coral")
        if name == "Annulus" or name in ("Sector", "AnnularSector"):
            raise Problem(n, "E-unsupported-call", f"{name} is not supported", "Draw it with Polygon points or an Arc.")
        if name == "Ellipse":
            self.kw(k, {"color", "width", "height", "stroke_width", "fill_opacity", "fill_color", "opacity"}, n, name)
            w, h = self.num(k.get("width", 2), n) / 2, self.num(k.get("height", 1), n) / 2
            pts = [(w * math.cos(i * math.tau / 96), h * math.sin(i * math.tau / 96)) for i in range(96)]
            return self.path_mob(pts, k, n, closed=True)
        if name == "Arc":
            self.kw(k, {"color", "radius", "start_angle", "angle", "stroke_width", "arc_center", "opacity"}, n, name)
            r = self.num(k.get("radius", a[0] if a else 1), n)
            s0 = self.num(k.get("start_angle", a[1] if len(a) > 1 else 0), n)
            ang = self.num(k.get("angle", a[2] if len(a) > 2 else math.tau / 4), n)
            c = self.point(k.get("arc_center", CONSTANTS["ORIGIN"]), n)
            steps = min(2000, max(8, int(abs(ang) / math.tau * 96)))
            pts = [(c[0] + r * math.cos(s0 + ang * i / steps), c[1] + r * math.sin(s0 + ang * i / steps)) for i in range(steps + 1)]
            return self.path_mob(pts, k, n)
        if name in ("Square", "Rectangle", "RoundedRectangle"):
            self.kw(k, {"color", "side_length", "width", "height", "stroke_width", "fill_opacity", "fill_color", "stroke_color", "opacity", "corner_radius"}, n, name)
            if name == "Square":
                w = h = self.num(k.get("side_length", a[0] if a else 2), n)
            else:
                w, h = self.num(k.get("width", 4), n), self.num(k.get("height", 2), n)
            pts = [(-w / 2, h / 2), (w / 2, h / 2), (w / 2, -h / 2), (-w / 2, -h / 2)]
            return self.path_mob(pts, k, n, closed=True)
        if name in ("Triangle", "RegularPolygon"):
            self.kw(k, {"color", "n", "radius", "stroke_width", "fill_opacity", "fill_color", "start_angle", "opacity"}, n, name)
            sides = 3 if name == "Triangle" else int(k.get("n", a[0] if a else 6))
            if not 3 <= sides <= 1000:
                raise Problem(n, "E-geometry", "a regular polygon needs 3 to 1000 sides")
            r = self.num(k.get("radius", 1), n)
            start = self.num(k.get("start_angle", math.pi / 2 if sides % 2 else math.pi / 2 - math.pi / sides), n)
            pts = [(r * math.cos(start + math.tau * i / sides), r * math.sin(start + math.tau * i / sides)) for i in range(sides)]
            return self.path_mob(pts, k, n, closed=True)
        if name in ("Polygon", "Polyline"):
            self.kw(k, {"color", "stroke_width", "fill_opacity", "fill_color", "stroke_color", "opacity"}, n, name)
            return self.path_mob([self.point(p, n) for p in a], k, n, closed=name == "Polygon")
        if name in ("Line", "DashedLine", "Arrow", "DoubleArrow", "Vector", "CurvedArrow"):
            self.kw(k, {"color", "stroke_width", "buff", "start", "end", "direction", "dash_length", "opacity", "path_arc", "angle", "stroke_color"}, n, name)
            if name == "Vector":
                start, end = CONSTANTS["ORIGIN"], self.point(a[0] if a else k.get("direction", CONSTANTS["RIGHT"]), n)
            else:
                start = self.point(a[0] if a else k.get("start", CONSTANTS["LEFT"]), n)
                end = self.point(a[1] if len(a) > 1 else k.get("end", CONSTANTS["RIGHT"]), n)
            buff = self.num(k.get("buff", 0), n)
            if buff:
                d = math.hypot(end[0] - start[0], end[1] - start[1])
                if d > 2 * buff:
                    u = [(end[0] - start[0]) / d, (end[1] - start[1]) / d]
                    start = vec(start[0] + u[0] * buff, start[1] + u[1] * buff, 0)
                    end = vec(end[0] - u[0] * buff, end[1] - u[1] * buff, 0)
            arc = self.num(k.get("path_arc", k.get("angle", math.pi / 4 if name == "CurvedArrow" else 0)), n)
            if arc:
                pts = [unscreen(p) for p in (arc_points(screen(start), screen(end), -arc))]
            else:
                pts = [start, end]
            extra = {}
            if name in ("Arrow", "Vector", "CurvedArrow"):
                extra["arrow"] = True
            if name == "DoubleArrow":
                extra["arrow"] = "both"
            if name == "DashedLine":
                extra["dash"] = "8 7"
            return self.path_mob(pts, k, n, **extra)
        if name == "Cross":
            self.kw(k, {"color", "stroke_width", "scale_factor"}, n, name)
            target = a[0] if a and isinstance(a[0], Mob) else None
            x0, y0, x1, y1 = self.bounds(target) if target else (480 - 30, 270 - 30, 480 + 30, 270 + 30)
            l1 = self.path_mob([unscreen((x0, y0)), unscreen((x1, y1))], k, n, default="coral")
            l2 = self.path_mob([unscreen((x0, y1)), unscreen((x1, y0))], k, n, default="coral")
            return self.group([l1, l2], n)
        if name in ("SurroundingRectangle", "BackgroundRectangle"):
            self.kw(k, {"color", "buff", "stroke_width", "fill_opacity", "corner_radius", "opacity"}, n, name)
            if not a or not isinstance(a[0], Mob):
                raise Problem(n, "E-type", f"{name}() needs a mobject")
            b = self.num(k.get("buff", 0.1 if name == "SurroundingRectangle" else 0), n) * UNIT
            x0, y0, x1, y1 = self.bounds(a[0])
            pts = [unscreen(p) for p in ((x0 - b, y0 - b), (x1 + b, y0 - b), (x1 + b, y1 + b), (x0 - b, y1 + b))]
            if name == "BackgroundRectangle":
                k = dict(k, fill_opacity=k.get("fill_opacity", 0.75), color=k.get("color", "#000000"))
            return self.path_mob(pts, k, n, closed=True, default="amber")
        if name == "Brace":
            self.kw(k, {"color", "direction", "buff", "sharpness"}, n, name)
            if not a or not isinstance(a[0], Mob):
                raise Problem(n, "E-type", "Brace() needs a mobject")
            d = self.point(a[1] if len(a) > 1 else k.get("direction", CONSTANTS["DOWN"]), n)
            return self.brace(a[0], d, self.num(k.get("buff", 0.2), n), k, n)
        if name in ("VGroup", "Group"):
            self.kw(k, set(), n, name)
            for x in a:
                if not isinstance(x, Mob):
                    raise Problem(n, "E-type", f"{name}() holds mobjects, got {type(x).__name__}")
            return self.group(a, n)
        if name == "VMobject":
            raise Problem(n, "E-unsupported-call", "bare VMobject() needs set_points_as_corners", "Use Polygon(...) or Polyline(...) instead.")
        if name == "Axes":
            return self.axes(a, k, n, plane=False)
        if name == "NumberPlane":
            return self.axes(a, k, n, plane=True)
        if name == "NumberLine":
            self.kw(k, {"x_range", "length", "color", "include_numbers", "include_tip", "unit_size", "stroke_width"}, n, name)
            xr = list(k.get("x_range", a[0] if a else [-8, 8, 1])) + [1]
            lo, hi, step = (self.num(v, n) for v in xr[:3])
            if not (hi > lo and step > 0) or (hi - lo) / step > 400:
                raise Problem(n, "E-budget", "NumberLine needs lo < hi and at most 400 ticks")
            length = self.num(k.get("length", (hi - lo) * k.get("unit_size", 1)), n)
            return self.number_line(lo, hi, step, length, k, n)
        if name in ("ParametricFunction", "FunctionGraph"):
            self.kw(k, {"t_range", "x_range", "color", "stroke_width", "use_smoothing", "discontinuities"}, n, name)
            if not a or not isinstance(a[0], Closure):
                raise Problem(n, "E-type", f"{name}() needs a lambda")
            rng = list(k.get("t_range" if name == "ParametricFunction" else "x_range", [0, 1] if name == "ParametricFunction" else [-FRAME_X, FRAME_X]))
            lo, hi = self.num(rng[0], n), self.num(rng[1], n)
            pts = []
            for i in range(201):
                t = lo + (hi - lo) * i / 200
                v = self.call_closure(a[0], [t], {}, n)
                pts.append(self.point(v, n) if name == "ParametricFunction" else vec(t, self.num(v, n, "function value"), 0))
            return self.path_mob(pts, k, n, default="amber")
        if self.sampling is not None and name in ("ValueTracker","always_redraw"):
            raise Problem(n,"E-updater","Create dependencies outside redraw functions")
        if name == "ValueTracker":
            t = Tracker(self.num(a[0] if a else k.get("value", 0), n), n)
            self.trackers.append(t)
            return t
        if name == "always_redraw":
            if not a or not isinstance(a[0], Closure) or a[0].params:
                raise Problem(n, "E-type", "always_redraw() needs a lambda without parameters")
            m = Mob("redraw", None, node=n, fn=a[0], line=n.lineno)
            m.extra["probe"] = self.redraw_value(m, None)
            return m
        if name in ("Angle", "RightAngle", "Elbow"):
            self.kw(k, {"radius", "length", "color", "other_angle", "quadrant", "stroke_width", "width", "angle"}, n, name)
            if name == "Elbow":
                w = self.num(k.get("width", 0.2), n)
                return self.path_mob([(w, 0), (w, w), (0, w)], k, n)
            if len(a) < 2 or not all(isinstance(x, Mob) and x.kind == "path" for x in a[:2]):
                raise Problem(n, "E-type", f"{name}() needs two lines")
            return self.angle_mark(a[0], a[1], name == "RightAngle", k, n)
        raise Problem(n, "E-unsupported-call", f"{name}() is not supported")

    def group(self, mobs, node):
        g = Mob("group", None, children=list(mobs), node=node)
        return g

    def brace(self, target, d, buff, k, n):
        x0, y0, x1, y1 = self.bounds(target)
        horizontal = abs(d[1]) >= abs(d[0])
        b = buff * UNIT
        depth = 0.18 * UNIT
        if horizontal:
            sign = -1 if d[1] < 0 else 1
            y = (y1 + b) if sign < 0 else (y0 - b)
            tip = y - sign * depth
            pts = [(x0, y), (x0 + 6, y - sign * depth / 2), ((x0 + x1) / 2 - 6, y - sign * depth / 2), ((x0 + x1) / 2, tip), ((x0 + x1) / 2 + 6, y - sign * depth / 2), (x1 - 6, y - sign * depth / 2), (x1, y)]
        else:
            sign = 1 if d[0] > 0 else -1
            x = (x1 + b) if sign > 0 else (x0 - b)
            tip = x + sign * depth
            pts = [(x, y0), (x + sign * depth / 2, y0 + 6), (x + sign * depth / 2, (y0 + y1) / 2 - 6), (tip, (y0 + y1) / 2), (x + sign * depth / 2, (y0 + y1) / 2 + 6), (x + sign * depth / 2, y1 - 6), (x, y1)]
        m = self.path_mob([unscreen(p) for p in pts], k, n)
        m.extra["brace_dir"] = d
        return m

    def angle_mark(self, l1, l2, right, k, n):
        p1, p2 = l1.item["points"], l2.item["points"]
        o = intersect(p1[0], p1[-1], p2[0], p2[-1])
        if o is None:
            raise Problem(n, "E-geometry", "the two lines are parallel")
        r = self.num(k.get("radius", k.get("length", 0.4 if not right else 0.3)), n) * UNIT
        u = far_dir(o, p1)
        v = far_dir(o, p2)
        if right:
            pts = [(o[0] + u[0] * r, o[1] + u[1] * r), (o[0] + (u[0] + v[0]) * r, o[1] + (u[1] + v[1]) * r), (o[0] + v[0] * r, o[1] + v[1] * r)]
        else:
            a0, a1 = math.atan2(u[1], u[0]), math.atan2(v[1], v[0])
            da = (a1 - a0 + math.pi) % math.tau - math.pi
            pts = [(o[0] + r * math.cos(a0 + da * i / 24), o[1] + r * math.sin(a0 + da * i / 24)) for i in range(25)]
        return self.path_mob([unscreen(p) for p in pts], k, n)

    def axes(self, a, k, n, plane):
        name = "NumberPlane" if plane else "Axes"
        self.kw(k, {"x_range", "y_range", "x_length", "y_length", "axis_config", "x_axis_config", "y_axis_config", "tips", "background_line_style", "faded_line_ratio", "color", "include_numbers"}, n, name)
        xr = list(k.get("x_range", a[0] if a else ([-FRAME_X, FRAME_X, 1] if plane else [-7, 7, 1])))
        yr = list(k.get("y_range", a[1] if len(a) > 1 else ([-FRAME_Y, FRAME_Y, 1] if plane else [-4, 4, 1])))
        xr += [1] * (3 - len(xr))
        yr += [1] * (3 - len(yr))
        x0, x1, xs = (self.num(v, n) for v in xr[:3])
        y0, y1, ys = (self.num(v, n) for v in yr[:3])
        if not (x1 > x0 and y1 > y0 and xs > 0 and ys > 0):
            raise Problem(n, "E-geometry", "axis ranges must increase with positive steps")
        xl = self.num(k.get("x_length", (x1 - x0) if plane else 12), n)
        yl = self.num(k.get("y_length", (y1 - y0) if plane else 6), n)
        lines = (x1 - x0) / xs + (y1 - y0) / ys
        if lines > 400:
            raise Problem(n, "E-budget", f"{name} would draw about {int(lines)} grid lines or ticks; the limit is 400", "Use a larger step in x_range / y_range.")
        mapping = {"x0": x0, "x1": x1, "y0": y0, "y1": y1, "xl": xl, "yl": yl, "cx": 0.0, "cy": 0.0}
        g = Mob("axes", None, children=[], node=n, map=mapping, plane=plane)
        c2p = lambda x, y: self.axes_point(g, x, y)  # noqa: E731
        kids = []
        if plane:
            style = {"color": "cyan", "opacity": 0.38, "stroke_width": 1.4}
            for i in range(int(math.floor(x0 / xs)), int(math.ceil(x1 / xs)) + 1):
                x = i * xs
                if x0 - 1e-9 <= x <= x1 + 1e-9 and abs(x) > 1e-12:
                    kids.append(self.path_mob([c2p(x, y0), c2p(x, y1)], style, n))
            for i in range(int(math.floor(y0 / ys)), int(math.ceil(y1 / ys)) + 1):
                y = i * ys
                if y0 - 1e-9 <= y <= y1 + 1e-9 and abs(y) > 1e-12:
                    kids.append(self.path_mob([c2p(x0, y), c2p(x1, y)], style, n))
        axis_color = k.get("color", "ink" if plane else "muted")
        ya = min(max(0, y0), y1)
        xa = min(max(0, x0), x1)
        tips = bool(k.get("tips", not plane))
        kids.append(self.path_mob([c2p(x0, ya), c2p(x1, ya)], {"color": axis_color, "stroke_width": 2}, n, arrow=tips or None))
        kids.append(self.path_mob([c2p(xa, y0), c2p(xa, y1)], {"color": axis_color, "stroke_width": 2}, n, arrow=tips or None))
        if not plane:
            t = 0.08
            for i in range(int(math.ceil(x0 / xs)), int(math.floor(x1 / xs)) + 1):
                x = i * xs
                if abs(x - xa) > 1e-9 and len(kids) < 400:
                    p = c2p(x, ya)
                    kids.append(self.path_mob([(p[0], p[1] - t), (p[0], p[1] + t)], {"color": axis_color, "stroke_width": 2}, n))
            for i in range(int(math.ceil(y0 / ys)), int(math.floor(y1 / ys)) + 1):
                y = i * ys
                if abs(y - ya) > 1e-9 and len(kids) < 400:
                    p = c2p(xa, y)
                    kids.append(self.path_mob([(p[0] - t, p[1]), (p[0] + t, p[1])], {"color": axis_color, "stroke_width": 2}, n))
        for m in kids:
            m.item.pop("arrow", None) if m.item.get("arrow") is None else None
        g.children = kids
        if k.get("include_numbers"):
            self.coordinates(g, n)
        return g

    def axes_point(self, g, x, y):
        m = g.extra["map"]
        return vec(
            m["cx"] + (x - (m["x0"] + m["x1"]) / 2) * m["xl"] / (m["x1"] - m["x0"]),
            m["cy"] + (y - (m["y0"] + m["y1"]) / 2) * m["yl"] / (m["y1"] - m["y0"]),
            0,
        )

    def coordinates(self, g, n):
        m = g.extra["map"]
        labels = []
        for axis in ("x", "y"):
            lo, hi = m[axis + "0"], m[axis + "1"]
            step = nice_step(lo, hi)
            v = math.ceil(lo / step) * step
            while v <= hi + 1e-9 and len(labels) < 60:
                if abs(v) > 1e-9:
                    p = self.axes_point(g, v, 0) if axis == "x" else self.axes_point(g, 0, v)
                    off = vec(0, -0.3, 0) if axis == "x" else vec(-0.3, 0, 0)
                    t = self.tex_mob(f"{v:g}", {"font_size": 24, "color": "muted"}, n)
                    t.item["at"] = screen((p[0] + off[0], p[1] + off[1]))
                    labels.append(t)
                v += step
        g.children.extend(labels)
        return self.group(labels, n)

    def number_line(self, lo, hi, step, length, k, n):
        c = lambda x: vec((x - (lo + hi) / 2) * length / (hi - lo), 0, 0)  # noqa: E731
        kids = [self.path_mob([c(lo), c(hi)], {"color": k.get("color", "muted"), "stroke_width": 2}, n, arrow=True if k.get("include_tip") else None)]
        kids[0].item.pop("arrow", None) if kids[0].item.get("arrow") is None else None
        i = math.ceil(lo / step)
        while i * step <= hi + 1e-9 and len(kids) < 400:
            p = c(i * step)
            kids.append(self.path_mob([(p[0], -0.1), (p[0], 0.1)], {"color": k.get("color", "muted"), "stroke_width": 2}, n))
            if k.get("include_numbers"):
                t = self.tex_mob(f"{i * step:g}", {"font_size": 24, "color": "muted"}, n)
                t.item["at"] = screen((p[0], -0.4))
                kids.append(t)
            i += 1
        g = Mob("axes", None, children=kids, node=n, map={"x0": lo, "x1": hi, "y0": -1, "y1": 1, "xl": length, "yl": 2, "cx": 0.0, "cy": 0.0}, plane=False)
        return g

    # -------------------------------------------------------- geometry
    def bounds(self, m):
        """Pixel bounding box (x0, y0, x1, y1) of a mobject's current geometry."""
        if m.kind == "redraw":
            # Evaluate at the current scene time so trackers report where it is now.
            when = self.sampling if self.sampling is not None else self.time
            try:
                return self.bounds(self.redraw_value(m, when))
            except Problem:
                return self.bounds(m.extra["probe"]) if m.extra.get("probe") else (480, 270, 480, 270)
        boxes = []
        for leaf in m.leaves():
            if leaf.kind == "redraw":
                boxes.append(self.bounds(leaf))
                continue
            it = leaf.item
            now = self.current(leaf)
            if it["kind"] == "path":
                xs = [p[0] for p in now["points"]]
                ys = [p[1] for p in now["points"]]
                boxes.append((min(xs), min(ys), max(xs), max(ys)))
            elif it["kind"] == "dot":
                x, y = now["at"]
                r = it.get("radius", 6)
                boxes.append((x - r, y - r, x + r, y + r))
            else:
                w, h = text_box(it)
                x, y = now["at"]
                if it.get("align") == "left":
                    x += w/2
                boxes.append((x - w / 2, y - h / 2, x + w / 2, y + h / 2))
        if not boxes:
            return (480, 270, 480, 270)
        return (min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes))

    def center(self, m):
        if isinstance(m, Camera):
            return vec(m.center[0], m.center[1], 0)
        if self.sampling is not None and m.leaf and m.kind in ("tex", "text", "dot"):
            if self.reads is not None and m.serial <= self.sample_serial:
                self.reads.add(m)
            return unscreen(position_at(m.item, self.sampling))
        x0, y0, x1, y1 = self.bounds(m)
        return unscreen(((x0 + x1) / 2, (y0 + y1) / 2))

    def translate_mob(self, m, dx, dy):
        """Shift geometry in pixels (for objects not yet on screen)."""
        for leaf in m.leaves():
            if leaf.kind == "redraw":
                continue
            it = leaf.item
            if "at" in it:
                it["at"] = [it["at"][0] + dx, it["at"][1] + dy]
            else:
                it["points"] = [[p[0] + dx, p[1] + dy] for p in it["points"]]
        if m.kind == "axes":
            m.extra["map"]["cx"] += dx / UNIT
            m.extra["map"]["cy"] -= dy / UNIT

    def scale_mob(self, m, k, about):
        for leaf in m.leaves():
            if leaf.kind == "redraw":
                continue
            it = leaf.item
            if "at" in it:
                it["at"] = [about[0] + (it["at"][0] - about[0]) * k, about[1] + (it["at"][1] - about[1]) * k]
                if "size" in it:
                    it["size"] *= abs(k)
                if "radius" in it:
                    it["radius"] *= abs(k)
            else:
                it["points"] = [[about[0] + (p[0] - about[0]) * k, about[1] + (p[1] - about[1]) * k] for p in it["points"]]
        if m.kind == "axes":
            mp = m.extra["map"]
            mp["xl"] *= k
            mp["yl"] *= k
            mp["cx"] = (about[0] - 480) / UNIT + (mp["cx"] - (about[0] - 480) / UNIT) * k
            mp["cy"] = (270 - about[1]) / UNIT + (mp["cy"] - (270 - about[1]) / UNIT) * k

    def rotate_mob(self, m, angle, about, node):
        c, s = math.cos(-angle), math.sin(-angle)

        def rot(p):
            x, y = p[0] - about[0], p[1] - about[1]
            return [about[0] + x * c - y * s, about[1] + x * s + y * c]

        for leaf in m.leaves():
            if leaf.kind == "redraw":
                continue
            it = leaf.item
            if "points" in it:
                it["points"] = [rot(p) for p in it["points"]]
            else:
                it["at"] = rot(it["at"])
                if it["kind"] in ("tex", "text") and abs(angle) > 1e-9:
                    self.warn(node, "W-rotate-text", "text and math cannot rotate in Lyranim; only its position was rotated")

    def place(self, m, op, args, kw, node):
        """Apply a positioning method to geometry. Returns nothing."""
        if op == "shift":
            total = vec(0, 0, 0)
            for a in args:
                total = Vec(x + y for x, y in zip(total, self.point(a, node)))
            self.translate_mob(m, total[0] * UNIT, -total[1] * UNIT)
        elif op == "move_to":
            target = self.point(args[0] if args else kw.get("point_or_mobject"), node)
            x0, y0, x1, y1 = self.bounds(m)
            edge = kw.get("aligned_edge")
            px = screen(target)
            cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
            if edge is not None:
                e = self.point(edge, node)
                tx0, ty0, tx1, ty1 = self.bounds(args[0]) if isinstance(args[0], Mob) else (px[0], px[1], px[0], px[1])
                if e[0]:
                    cx, px[0] = (x1, tx1) if e[0] > 0 else (x0, tx0)
                if e[1]:
                    cy, px[1] = (y0, ty0) if e[1] > 0 else (y1, ty1)
            self.translate_mob(m, px[0] - cx, px[1] - cy)
        elif op == "next_to":
            target = args[0] if args else kw.get("mobject_or_point")
            d = self.point(args[1] if len(args) > 1 else kw.get("direction", CONSTANTS["RIGHT"]), node)
            buff = self.num(kw.get("buff", args[2] if len(args) > 2 else 0.25), node) * UNIT
            if isinstance(target, Mob):
                tx0, ty0, tx1, ty1 = self.bounds(target)
            else:
                p = screen(self.point(target, node))
                tx0, ty0, tx1, ty1 = p[0], p[1], p[0], p[1]
            x0, y0, x1, y1 = self.bounds(m)
            dx = dy = 0.0
            if d[0] > 0:
                dx = tx1 + buff - x0
            elif d[0] < 0:
                dx = tx0 - buff - x1
            else:
                dx = (tx0 + tx1) / 2 - (x0 + x1) / 2
            if d[1] > 0:
                dy = ty0 - buff - y1
            elif d[1] < 0:
                dy = ty1 + buff - y0
            else:
                dy = (ty0 + ty1) / 2 - (y0 + y1) / 2
            edge = kw.get("aligned_edge")
            if edge is not None:
                e = self.point(edge, node)
                if e[0] and not d[0]:
                    dx = (tx1 - x1) if e[0] > 0 else (tx0 - x0)
                if e[1] and not d[1]:
                    dy = (ty0 - y0) if e[1] > 0 else (ty1 - y1)
            self.translate_mob(m, dx, dy)
        elif op in ("to_edge", "to_corner"):
            d = self.point(args[0] if args else kw.get("edge", kw.get("corner", CONSTANTS["LEFT"] if op == "to_edge" else CONSTANTS["DL"])), node)
            buff = self.num(kw.get("buff", args[1] if len(args) > 1 else 0.5), node) * UNIT
            x0, y0, x1, y1 = self.bounds(m)
            dx = dy = 0.0
            if d[0] > 0:
                dx = 960 - buff - x1
            elif d[0] < 0:
                dx = buff - x0
            if d[1] > 0:
                dy = buff - y0
            elif d[1] < 0:
                dy = 540 - buff - y1
            self.translate_mob(m, dx, dy)
        elif op in ("center",):
            x0, y0, x1, y1 = self.bounds(m)
            self.translate_mob(m, 480 - (x0 + x1) / 2, 270 - (y0 + y1) / 2)
        elif op in ("scale", "scale_to_fit_width", "scale_to_fit_height", "set_width", "set_height", "stretch_to_fit_width"):
            x0, y0, x1, y1 = self.bounds(m)
            if op == "scale":
                k = self.num(args[0] if args else kw.get("scale_factor"), node)
            else:
                want = self.num(args[0], node) * UNIT
                have = (x1 - x0) if "width" in op else (y1 - y0)
                k = want / have if have else 1
            about = kw.get("about_point")
            about = screen(self.point(about, node)) if about is not None else [(x0 + x1) / 2, (y0 + y1) / 2]
            self.scale_mob(m, k, about)
        elif op == "rotate":
            angle = self.num(args[0] if args else kw.get("angle"), node)
            about = kw.get("about_point")
            x0, y0, x1, y1 = self.bounds(m)
            about = screen(self.point(about, node)) if about is not None else [(x0 + x1) / 2, (y0 + y1) / 2]
            self.rotate_mob(m, angle, about, node)
        elif op == "flip":
            x0, y0, x1, y1 = self.bounds(m)
            self.rotate_mob(m, math.pi, [(x0 + x1) / 2, (y0 + y1) / 2], node)
        elif op == "arrange":
            if m.leaf:
                raise Problem(node, "E-type", "arrange() needs a VGroup")
            d = self.point(args[0] if args else kw.get("direction", CONSTANTS["RIGHT"]), node)
            buff = self.num(kw.get("buff", args[1] if len(args) > 1 else 0.25), node) * UNIT
            edge = kw.get("aligned_edge")
            prev = None
            for c in m.children:
                if prev is not None:
                    self.place(c, "next_to", [prev, d], {"buff": buff / UNIT, **({"aligned_edge": edge} if edge is not None else {})}, node)
                prev = c
            if kw.get("center", True):
                self.place(m, "center", [], {}, node)
        elif op == "apply_matrix":
            mat = args[0] if args else kw.get("matrix")
            self.apply_matrix(m, mat, node)
        elif op == "apply_function":
            fn = args[0]
            if not isinstance(fn, Closure):
                raise Problem(node, "E-type", "apply_function() needs a lambda")
            for leaf in m.leaves():
                it = leaf.item
                if "points" in it:
                    dense = densify(it["points"], 40)
                    it["points"] = [screen(self.point(self.call_closure(fn, [unscreen(p)], {}, node), node)) for p in dense]
                elif "at" in it:
                    it["at"] = screen(self.point(self.call_closure(fn, [unscreen(it["at"])], {}, node), node))
        else:
            raise Problem(node, "E-unsupported-call", f".{op}() is not supported")

    def apply_matrix(self, m, mat, node):
        if not (isinstance(mat, (list, tuple)) and len(mat) == 2 and all(isinstance(r, (list, tuple)) and len(r) == 2 for r in mat)):
            raise Problem(node, "E-type", "apply_matrix() needs a 2x2 matrix")
        (a, b), (c, d) = [[self.num(x, node) for x in r] for r in mat]

        def f(p):
            u = unscreen(p)
            return screen((a * u[0] + b * u[1], c * u[0] + d * u[1]))

        for leaf in m.leaves():
            it = leaf.item
            if "points" in it:
                it["points"] = [f(p) for p in it["points"]]
                leaf.extra["matrix"] = True
            elif "at" in it:
                it["at"] = f(it["at"])

    # ---------------------------------------------------------- methods
    def method(self, obj, name, args, kw, n):
        if self.sampling is not None:
            # Readers may observe captured dependencies. Only fresh mobjects
            # (the isolated updater argument or a new drawing) can be edited.
            if isinstance(obj, Mob):
                read = name.startswith("get_") or name in (
                    "copy",
                    "c2p",
                    "n2p",
                    "p2c",
                    "coords_to_point",
                    "point_to_coords",
                    "plot",
                    "point_from_proportion",
                )
                if not read and (
                    name in ("add_updater", "remove_updater", "clear_updaters")
                    or obj.serial <= self.sample_serial
                    or any(x.serial <= self.sample_serial for x in obj.leaves())
                ):
                    raise Problem(n, "E-updater", "A redraw cannot change captured mobjects")
                if name == "become" and len(args) == 1 and isinstance(args[0], Mob):
                    return self.snapshot(args[0])
            elif not (isinstance(obj, Tracker) and name == "get_value"):
                raise Problem(n,"E-updater","A redraw cannot change scene state")
        if isinstance(obj, SelfRef):
            return self.self_method(name, args, kw, n)
        if isinstance(obj, Proxy):
            if name in ("set_value", "increment_value") and isinstance(obj.target, Tracker):
                obj.ops.append((name, args, kw, n))
                return obj
            if name == "set_run_time":
                obj.kw["run_time"] = args[0]
                return obj
            obj.ops.append((name, args, kw, n))
            return obj
        if isinstance(obj, Tracker):
            if name == "get_value":
                if self.sampling is not None:
                    if self.reads is not None:
                        self.reads.add(obj)
                    return obj.at(self.sampling)
                return obj.value
            if name in ("set_value", "increment_value"):
                v = self.num(args[0], n)
                new = v if name == "set_value" else obj.value + v
                obj.keys.append((self.time, self.time, obj.value, new, "linear"))
                obj.value = new
                return obj
            raise Problem(n, "E-unsupported-call", f"ValueTracker.{name}() is not supported")
        if isinstance(obj, Camera):
            return self.camera_method(obj, name, args, kw, n, instant=True)
        if not isinstance(obj, Mob):
            raise Problem(n, "E-unsupported-call", f".{name}() on {type(obj).__name__} is not supported")
        m = obj
        if name in ("get_center", "get_top", "get_bottom", "get_left", "get_right", "get_corner", "get_start", "get_end", "get_x", "get_y", "get_critical_point", "get_boundary_point"):
            return self.getter(m, name, args, n)
        if name in ("get_width", "get_height"):
            x0, y0, x1, y1 = self.bounds(m)
            return (x1 - x0) / UNIT if name == "get_width" else (y1 - y0) / UNIT
        if name == "copy":
            return self.copy(m)
        if name in ("add", "add_to_back"):
            if m.leaf:
                raise Problem(n, "E-unsupported-call", "adding children to a leaf mobject is not supported", "Collect related objects in a VGroup instead.")
            m.children.extend(x for x in args if isinstance(x, Mob))
            return m
        if name == "remove" and not m.leaf:
            m.children = [c for c in m.children if c not in args]
            return m
        if name in ("clear_updaters", "remove_updater") and m.kind == "redraw" and "base" in m.extra:
            if name == "remove_updater" and (not args or args[0] is not m.extra.get("fn")):
                raise Problem(n, "E-updater", "Updater does not match")
            m.extra["freeze"] = self.time
            return m
        if name in ("add_updater", "remove_updater"):
            fn = args[0] if args else None
            call = fn.body if isinstance(fn, Closure) and fn.is_lambda and len(fn.params) == 1 else None
            while (
                isinstance(call, ast.Call)
                and isinstance(call.func, ast.Attribute)
                and call.func.attr
                in ("set_value", "set_x", "set_y", "move_to", "next_to", "become", "set_color", "set_opacity")
            ):
                call = call.func.value
            if (
                name != "add_updater"
                or len(args) != 1
                or kw
                or not m.leaf
                or m.kind == "redraw"
                or not isinstance(call, ast.Name)
                or call is fn.body
                or call.id != fn.params[0]
            ):
                raise Problem(
                    n,
                    "E-updater",
                    "Use a single-argument lambda that sets an absolute value or position",
                    "Use always_redraw(lambda: ...) driven by a ValueTracker for other redraws.",
                )
            self.make_redraw(m, n, fn=fn)
            return m
        if name == "get_value" and "number" in m.extra:
            tracker = m.extra["number"]
            return self.method(tracker, name, args, kw, n)
        if name == "get_value" and m.kind == "tex":
            return float(m.item["value"])
        if name == "become":
            raise Problem(n, "E-unsupported-call", ".become() is not supported", "Use Transform(a, b) or ReplacementTransform(a, b).")
        if name in COSMETIC:
            self.info(n, "I-ignored-call", f".{name}() is cosmetic and ignored")
            return m
        if m.kind == "axes" and name in ("plot", "get_graph", "c2p", "coords_to_point", "n2p", "number_to_point", "i2gp", "input_to_graph_point", "get_axis_labels", "get_x_axis_label", "get_y_axis_label", "add_coordinates", "get_area", "get_riemann_rectangles", "plot_parametric_curve", "get_vertical_line", "get_lines_to_point", "point_to_coords", "p2c", "get_graph_label"):
            return self.axes_method(m, name, args, kw, n)
        if name in ("set_color", "set_fill", "set_stroke", "set_opacity", "fade", "set_color_by_tex", "set_color_by_gradient", "set_value", "match_color"):
            return self.restyle(m, name, args, kw, n, animated=None)
        if name in ("shift", "move_to", "next_to", "to_edge", "to_corner", "center", "scale", "rotate", "arrange", "flip", "apply_matrix", "apply_function", "scale_to_fit_width", "scale_to_fit_height", "set_width", "set_height", "stretch_to_fit_width", "align_to", "match_x", "match_y", "set_x", "set_y", "set_z"):
            self.move(m, name, args, kw, n)
            return m
        if name == "generate_target":
            m.extra["target"] = self.copy(m)
            return m.extra["target"]
        if name == "target":
            return m.extra.get("target")
        if name in ("get_vertices", "get_anchors", "get_points"):
            if not (m.leaf and m.item and "points" in m.item):
                raise Problem(n, "E-type", f".{name}() needs a path")
            return [unscreen(p) for p in m.item["points"]]
        if name in ("get_tip", "get_vector", "get_unit_vector", "get_angle", "get_length", "point_from_proportion", "get_tex_string"):
            return self.leaf_query(m, name, args, n)
        raise Problem(n, "E-unsupported-call", f"{m.kind} method .{name}() is not supported")

    def leaf_query(self, m, name, args, n):
        it = m.item or {}
        if name == "get_tex_string":
            return it.get("value", "")
        pts = it.get("points")
        if not pts:
            raise Problem(n, "E-type", f".{name}() needs a path")
        a, b = unscreen(pts[0]), unscreen(pts[-1])
        if name == "get_tip":
            return self.leaf("dot", {"kind": "dot", "at": pts[-1], "radius": 3, "color": it.get("color", "ink")}, n)
        if name in ("get_vector",):
            return vec(b[0] - a[0], b[1] - a[1], 0)
        if name == "get_unit_vector":
            d = math.hypot(b[0] - a[0], b[1] - a[1]) or 1
            return vec((b[0] - a[0]) / d, (b[1] - a[1]) / d, 0)
        if name == "get_angle":
            return math.atan2(b[1] - a[1], b[0] - a[0])
        if name == "get_length":
            return math.hypot(b[0] - a[0], b[1] - a[1])
        if name == "point_from_proportion":
            k = self.num(args[0], n)
            return unscreen(along_polyline(pts, min(max(k, 0), 1)))
        raise Problem(n, "E-unsupported-call", f".{name}()")

    def getter(self, m, name, args, n):
        if name in ("get_start", "get_end") and m.leaf and m.item and "points" in m.item:
            return unscreen(m.item["points"][0 if name == "get_start" else -1])
        if self.sampling is not None and m.leaf and m.kind in ("tex", "text", "dot"):
            c = self.center(m)
        else:
            c = None
        x0, y0, x1, y1 = self.bounds(m)
        if c is not None:
            w, h = (x1 - x0) / 2, (y1 - y0) / 2
            cx, cy = screen(c)
            x0, x1, y0, y1 = cx - w, cx + w, cy - h, cy + h
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        if name in ("get_center", "get_start", "get_end"):
            return unscreen((cx, cy))
        if name == "get_x":
            return unscreen((cx, cy))[0]
        if name == "get_y":
            return unscreen((cx, cy))[1]
        if name == "get_top":
            return unscreen((cx, y0))
        if name == "get_bottom":
            return unscreen((cx, y1))
        if name == "get_left":
            return unscreen((x0, cy))
        if name == "get_right":
            return unscreen((x1, cy))
        d = self.point(args[0], n) if args else vec(0, 0, 0)
        px = x1 if d[0] > 0 else x0 if d[0] < 0 else cx
        py = y0 if d[1] > 0 else y1 if d[1] < 0 else cy
        return unscreen((px, py))

    def current(self, leaf):
        """Geometry of ``leaf`` after the animations emitted so far.

        Emitted items keep their initial geometry; motion is recorded in
        ``extra`` ("pos" for anchored items, "points" for paths) on the
        canonical leaf that owns the effects.
        """
        c = self.canonical(leaf)
        it = c.item if c.item is not None else leaf.item
        if "at" in it:
            return {"at": list(c.extra.get("pos", it["at"]))}
        return {"points": [list(p) for p in c.extra.get("points", it["points"])]}

    def snapshot(self, m):
        """Detached copy of ``m`` at its current geometry, for positioning methods."""
        shadow = self.copy(m)
        for leaf, ghost in zip(m.leaves(), shadow.leaves()):
            for key in ("alias_of", "pos", "points", "offset"):
                ghost.extra.pop(key, None)
            if leaf.kind != "redraw" and leaf.item is not None:
                ghost.item.update(self.current(leaf))
        return shadow

    def copy(self, m):
        c = Mob(m.kind, copy.deepcopy(m.item), children=[self.copy(x) for x in m.children], node=m.node, **copy.copy(m.extra))
        if m.kind == "axes":
            c.extra["map"] = dict(m.extra["map"])
        return c

    def axes_method(self, g, name, args, kw, n):
        mp = g.extra["map"]
        if name in ("c2p", "coords_to_point", "n2p", "number_to_point"):
            if len(args) == 1 and isinstance(args[0], (list, tuple)):
                args = list(args[0])
            x = self.num(args[0], n)
            y = self.num(args[1], n) if len(args) > 1 else 0
            return self.axes_point(g, x, y)
        if name in ("p2c", "point_to_coords"):
            p = self.point(args[0], n)
            return vec(
                (mp["x0"] + mp["x1"]) / 2 + (p[0] - mp["cx"]) * (mp["x1"] - mp["x0"]) / mp["xl"],
                (mp["y0"] + mp["y1"]) / 2 + (p[1] - mp["cy"]) * (mp["y1"] - mp["y0"]) / mp["yl"],
                0,
            )
        if name in ("plot", "get_graph"):
            self.kw(kw, {"x_range", "color", "stroke_width", "use_smoothing", "discontinuities", "dt"}, n, name)
            fn = args[0] if args else None
            if not isinstance(fn, Closure):
                raise Problem(n, "E-type", "plot() needs a lambda or function")
            rng = list(kw.get("x_range", [mp["x0"], mp["x1"]]))
            lo, hi = self.num(rng[0], n), self.num(rng[1], n)
            pts = []
            for i in range(201):
                x = lo + (hi - lo) * i / 200
                y = self.num(self.call_closure(fn, [x], {}, n), n, f"function value at x={x:g}")
                pts.append(self.axes_point(g, x, y))
            m = self.path_mob(pts, kw, n, default="amber")
            m.extra["graph"] = (fn, g)
            return m
        if name == "plot_parametric_curve":
            fn = args[0]
            rng = list(kw.get("t_range", [0, 1]))
            lo, hi = self.num(rng[0], n), self.num(rng[1], n)
            pts = []
            for i in range(201):
                t = lo + (hi - lo) * i / 200
                v = self.call_closure(fn, [t], {}, n)
                pts.append(self.axes_point(g, self.num(v[0], n), self.num(v[1], n)))
            return self.path_mob(pts, kw, n, default="amber")
        if name in ("i2gp", "input_to_graph_point"):
            x = self.num(args[0], n)
            graph = args[1]
            if not (isinstance(graph, Mob) and "graph" in graph.extra):
                raise Problem(n, "E-type", "input_to_graph_point() needs a graph from axes.plot")
            fn, _ = graph.extra["graph"]
            return self.axes_point(g, x, self.num(self.call_closure(fn, [x], {}, n), n))
        if name in ("get_axis_labels", "get_x_axis_label", "get_y_axis_label"):
            def lab(v, default):
                if isinstance(v, Mob):
                    return v
                return self.tex_mob(v if isinstance(v, str) else default, {"font_size": 36}, n)

            x_end = self.axes_point(g, mp["x1"], min(max(0, mp["y0"]), mp["y1"]))
            y_end = self.axes_point(g, min(max(0, mp["x0"]), mp["x1"]), mp["y1"])
            out = []
            if name in ("get_axis_labels", "get_x_axis_label"):
                xl = lab(kw.get("x_label", args[0] if args else "x"), "x")
                self.place(xl, "next_to", [x_end, CONSTANTS["UR"] if name == "get_axis_labels" else CONSTANTS["RIGHT"]], {"buff": 0.15}, n)
                out.append(xl)
            if name in ("get_axis_labels", "get_y_axis_label"):
                yl = lab(kw.get("y_label", args[1] if len(args) > 1 else (args[0] if args and name == "get_y_axis_label" else "y")), "y")
                self.place(yl, "next_to", [y_end, CONSTANTS["UR"] if name == "get_axis_labels" else CONSTANTS["UP"]], {"buff": 0.15}, n)
                out.append(yl)
            return out[0] if len(out) == 1 else self.group(out, n)
        if name == "add_coordinates":
            self.coordinates(g, n)
            return g
        if name == "get_area":
            graph = args[0]
            if not (isinstance(graph, Mob) and "graph" in graph.extra):
                raise Problem(n, "E-type", "get_area() needs a graph from axes.plot")
            fn, _ = graph.extra["graph"]
            rng = list(kw.get("x_range", args[1] if len(args) > 1 else [mp["x0"], mp["x1"]]))
            lo, hi = self.num(rng[0], n), self.num(rng[1], n)
            top = [self.axes_point(g, lo + (hi - lo) * i / 100, self.num(self.call_closure(fn, [lo + (hi - lo) * i / 100], {}, n), n)) for i in range(101)]
            pts = top + [self.axes_point(g, hi, 0), self.axes_point(g, lo, 0)]
            k2 = {"color": kw.get("color", "cyan"), "fill_opacity": kw.get("opacity", 0.3), "stroke_width": 0}
            return self.path_mob(pts, k2, n, closed=True)
        if name == "get_riemann_rectangles":
            graph = args[0]
            if not (isinstance(graph, Mob) and "graph" in graph.extra):
                raise Problem(n, "E-type", "get_riemann_rectangles() needs a graph from axes.plot")
            fn, _ = graph.extra["graph"]
            rng = list(kw.get("x_range", [mp["x0"], mp["x1"]]))
            lo, hi = self.num(rng[0], n), self.num(rng[1], n)
            dx = self.num(kw.get("dx", 0.1), n)
            count = int(round((hi - lo) / dx))
            if not 1 <= count <= 2000:
                raise Problem(n, "E-budget", "use 1 to 2000 Riemann rectangles")
            where = kw.get("input_sample_type", "left")
            rects = []
            for i in range(count):
                a, b = lo + i * dx, lo + (i + 1) * dx
                x = {"left": a, "right": b, "center": (a + b) / 2}.get(where, a)
                y = self.num(self.call_closure(fn, [x], {}, n), n)
                pts = [self.axes_point(g, a, 0), self.axes_point(g, a, y), self.axes_point(g, b, y), self.axes_point(g, b, 0)]
                rects.append(self.path_mob(pts, {"color": kw.get("color", "cyan"), "fill_opacity": kw.get("fill_opacity", 0.5), "stroke_width": 1}, n, closed=True))
            return self.group(rects, n)
        if name in ("get_vertical_line", "get_lines_to_point"):
            p = self.point(args[0], n)
            base = self.axes_point(g, self.axes_method(g, "p2c", [p], {}, n)[0], 0)
            m = self.path_mob([base, p], {"color": kw.get("color", "muted"), "stroke_width": 2}, n, dash="6 6")
            return m
        if name == "get_graph_label":
            graph, label = args[0], (args[1] if len(args) > 1 else kw.get("label", "f(x)"))
            t = label if isinstance(label, Mob) else self.tex_mob(str(label), {"font_size": 36, "color": graph.item.get("color", "ink")}, n)
            end = graph.item["points"][-1]
            self.place(t, "next_to", [unscreen(end), CONSTANTS["UR"]], {"buff": 0.15}, n)
            return t
        raise Problem(n, "E-unsupported-call", f"Axes.{name}() is not supported")

    def restyle(self, m, name, args, kw, n, animated):
        """Color/opacity changes. ``animated`` is (start, duration) when inside play."""
        changes = {}
        if name in ("set_color", "match_color"):
            c = args[0] if args else kw.get("color")
            if isinstance(c, Mob):
                c = c.item.get("color", "ink") if c.leaf else "ink"
            changes["color"] = self.color(c, n)
        elif name == "set_fill":
            c = args[0] if args else kw.get("color")
            if c is not None:
                changes["fill"] = self.color(c, n)
            op = kw.get("opacity", args[1] if len(args) > 1 else None)
            if op is not None:
                changes["fillOpacity"] = min(1, max(0, self.num(op, n)))
        elif name == "set_stroke":
            c = args[0] if args else kw.get("color")
            if c is not None:
                changes["color"] = self.color(c, n)
            if "width" in kw or len(args) > 1:
                changes["width"] = self.num(kw.get("width", args[1] if len(args) > 1 else 4), n) * 0.75
        elif name in ("set_opacity", "fade"):
            v = self.num(args[0] if args else kw.get("opacity", 0.5 if name == "fade" else 1), n)
            changes["opacity"] = min(1, max(0, 1 - v if name == "fade" else v))
        elif name in ("set_color_by_tex", "set_color_by_gradient"):
            self.warn(n, "W-partial-color", f".{name}() is not translated; Lyranim colors whole formulas", "Split the formula into separate MathTex objects or use Scene.match(..., highlight=[...]).")
            return m
        elif name == "set_value":
            new = self.num(args[0] if args else kw.get("value"), n)
            if m.kind == "tex" and re.fullmatch(r"-?\d+(\.\d+)?", m.item["value"]):
                old = m.item["value"]
                places = len(old.partition(".")[2])
                if not animated and not m.on:
                    m.item["value"] = _decimal(new, places)
                    return m
                self.make_redraw(m, n, number=Tracker(float(old), n), places=places)
            if "number" in m.extra:
                v = m.extra["number"]
                start, d, r = animated or (self.time, 0, "linear")
                v.keys.append((start, start + d, v.value, new, r or "smooth"))
                v.value = new
                if animated and not m.on:
                    self.reveal(m,"create",start,0,None,n)
                return m
            raise Problem(n, "E-unsupported-call", ".set_value() needs a DecimalNumber or ValueTracker")
        for leaf in m.leaves():
            if leaf.kind == "redraw":
                continue
            if leaf.on or animated:
                if any(leaf.item.get(k) != v for k, v in changes.items()):
                    self.warn(
                        n,
                        "W-style-animation",
                        f"style change ({', '.join(sorted(changes))}) on an object already on screen is not animatable in Lyranim; it is ignored",
                        "Set colors before adding the object, or cross-fade to a recolored copy with FadeOut/FadeIn.",
                    )
                continue
            it = leaf.item
            for k, v in changes.items():
                if k in ("fill", "fillOpacity") and it["kind"] != "path":
                    continue
                if k == "width" and it["kind"] != "path":
                    continue
                it[k] = v
            if it.get("fill") is not None and "fillOpacity" not in it:
                it["fillOpacity"] = 1
            if "fillOpacity" in it and "fill" not in it and it["kind"] == "path":
                it["fill"] = it.get("color", "ink")
            if it.get("fillOpacity") == 0:
                it.pop("fill", None)
                it.pop("fillOpacity", None)
        return m

    def move(self, m, name, args, kw, n):
        """A positioning method called as a statement (outside play)."""
        if name in ("align_to", "match_x", "match_y", "set_x", "set_y", "set_z"):
            args, kw, name = self.normalize_alignment(m, name, args, kw, n)
        on = [leaf for leaf in m.leaves() if leaf.on]
        if not on:
            self.place(m, name, args, kw, n)
            return
        shadow = self.snapshot(m)
        self.place(shadow, name, args, kw, n)
        self.retarget(m, shadow, self.time, 0, None, 0, n)

    def normalize_alignment(self, m, name, args, kw, n):
        x0, y0, x1, y1 = self.bounds(m)
        if name in ("set_x", "set_y", "set_z"):
            v = self.num(args[0], n)
            c = unscreen(((x0 + x1) / 2, (y0 + y1) / 2))
            if name == "set_z":
                return [vec(0, 0, 0)], {}, "shift"
            return [vec(v - c[0], 0, 0) if name == "set_x" else vec(0, v - c[1], 0)], {}, "shift"
        target = args[0]
        tx0, ty0, tx1, ty1 = self.bounds(target) if isinstance(target, Mob) else (*screen(self.point(target, n)), *screen(self.point(target, n)))
        if name == "match_x":
            return [vec(((tx0 + tx1) - (x0 + x1)) / 2 / UNIT, 0, 0)], {}, "shift"
        if name == "match_y":
            return [vec(0, -((ty0 + ty1) - (y0 + y1)) / 2 / UNIT, 0)], {}, "shift"
        d = self.point(args[1] if len(args) > 1 else kw.get("direction", CONSTANTS["LEFT"]), n)
        dx = (tx1 - x1 if d[0] > 0 else tx0 - x0) if d[0] else 0
        dy = (ty0 - y0 if d[1] > 0 else ty1 - y1) if d[1] else 0
        return [vec(dx / UNIT, -dy / UNIT, 0)], {}, "shift"

    def camera_method(self, cam, name, args, kw, n, instant):
        if name == "get_center":
            return self.center(cam)
        if name == "save_state":
            cam.saved = (list(cam.center), cam.width)
            return cam
        if name == "restore":
            if cam.saved:
                cam.center, cam.width = list(cam.saved[0]), cam.saved[1]
                if instant:
                    self.focus_to(cam, self.time, 0, None)
            return cam
        if name == "to_corner" and cam is self.zoom_display:
            u = self.point(args[0] if args else CONSTANTS["UR"], n)
            margin = cam.width / 2 + self.num(kw.get("buff", 0.5), n)
            cam.center = [(x > 0 and 1 or x < 0 and -1 or 0) * (s - margin) for x, s in zip(u, (FRAME_X, FRAME_Y))]
        elif name == "move_to":
            p = self.point(args[0], n)
            cam.center = [p[0], p[1]]
        elif name == "shift":
            p = self.point(args[0], n)
            cam.center = [cam.center[0] + p[0], cam.center[1] + p[1]]
        elif name == "scale":
            cam.width *= self.num(args[0], n)
        elif name in ("set_width", "set"):
            cam.width = self.num(args[0] if args else kw.get("width"), n)
        else:
            raise Problem(n, "E-unsupported-call", f"camera.frame.{name}() is not supported")
        if not cam.width > 0 or not math.isfinite(cam.width):
            raise Problem(n, "E-type", "Invalid camera width")
        if instant:
            self.focus_to(cam, self.time, 0, None)
        return cam

    def focus_to(self, cam, start, duration, ease_name):
        entry = {
            "center": screen(cam.center),
            "zoom": (2 * FRAME_X) / cam.width,
            "start": start,
            "duration": duration,
        }
        if ease_name and ease_name != "smooth":
            entry["ease"] = ease_name
        if cam is self.zoom_camera:
            if self.loupe:
                entry["zoom"] = self.zoom_display.width / cam.width
                self.loupe.setdefault("track", []).append(entry)
        elif cam is self.zoom_display:
            if self.loupe:
                raise Problem(None, "E-unsupported-call", "Position the inset before activation")
        else:
            self.focus.append(entry)

    # -------------------------------------------------------- self.* calls
    def self_method(self, name, args, kw, n):
        if name == "activate_zooming":
            if self.loupe:
                raise Problem(n, "E-unsupported-call", "Loupe already active")
            display, cam = self.zoom_display, self.zoom_camera
            r = display.width * UNIT / 2
            if r > 480:
                raise Problem(n, "E-geometry", "Inset exceeds stage")
            self.loupe = dict(
                at=screen(display.center),
                radius=r,
                start=self.time,
                center=screen(cam.center),
                zoom=display.width / cam.width,
            )
            if (args and args[0]) or kw.get("animate"):
                self.info(n, "I-zoom", "The loupe appears immediately. Animate its frame to pan or zoom.")
            return None
        if name in ("add_transformable_mobject", "add_moving_mobject"):
            name = "add"
        if name == "add_vector":
            x = args[0] if args else kw["vector"]
            v = x if isinstance(x, Mob) else self.construct("Vector", [x], {"color": kw.get("color", "cyan")}, n)
            if kw.get("animate", True):
                self.play([self.animation("Create", [v], {}, n)], {}, n)
            else:
                self.self_method("add", [v], {}, n)
            return v
        if name == "apply_matrix":
            mat = args[0] if args else kw["matrix"]
            active = [m for m in self.order if m.on and m.kind != "redraw"]
            if not active:
                active = [
                    self.self_method("add_vector", [CONSTANTS[d]], {"color": c, "animate": False}, n)
                    for d, c in (("RIGHT", "cyan"), ("UP", "amber"))
                ]
            return self.play([self.animation("ApplyMatrix",[mat,self.group(active,n)],{},n)],kw,n)
        if name in self.methods:
            return self.call_closure(self.methods[name], args, dict(kw), n)
        if name == "wait":
            d = self.num(args[0] if args else kw.get("duration", 1), n, "wait duration")
            if d < 0:
                raise Problem(n, "E-type", "wait() needs a nonnegative duration")
            self.time += d
            return None
        if name == "pause":
            self.time += self.num(args[0] if args else 1, n)
            return None
        if name == "wait_until":
            raise Problem(n, "E-unsupported-call", "wait_until() depends on runtime state", "Use self.wait(seconds).")
        if name in ("add", "add_foreground_mobject", "add_foreground_mobjects", "bring_to_front", "bring_to_back"):
            for x in args:
                if isinstance(x, Tracker):
                    continue
                if not isinstance(x, Mob):
                    raise Problem(n, "E-type", "self.add() takes mobjects")
                for leaf in x.leaves():
                    self.reveal(leaf, "create", self.time, 0, None, n)
            return None
        if name == "remove":
            for x in args:
                if isinstance(x, Mob):
                    for leaf in x.leaves():
                        self.hide(leaf, self.time, 0, None, n, quiet=True)
            return None
        if name == "clear":
            for leaf in list(self.order):
                if leaf.on:
                    self.hide(leaf, self.time, 0, None, n, quiet=True)
            return None
        if name == "next_section":
            self.info(n, "I-section", "sections are ignored; use Scene.block(...) to split pages")
            return None
        if name == "add_sound":
            self.warn(n, "W-sound", "sounds are not embedded; attach narration with WebVTT instead")
            return None
        if name == "play":
            return self.play(args, kw, n)
        raise Problem(n, "E-unsupported-call", f"self.{name}() is not supported")

    # ------------------------------------------------------------ playing
    def animation(self, name, a, k, n):
        if name == "Wait":
            return Anim("wait", n, run_time=k.get("run_time", a[0] if a else 1))
        if name in ("LaggedStart", "AnimationGroup", "Succession"):
            subs = [x for x in a]
            for s in subs:
                if not isinstance(s, (Anim, Proxy)):
                    raise Problem(n, "E-type", f"{name}() holds animations")
            lag = k.get("lag_ratio", 0.05 if name == "LaggedStart" else (1.0 if name == "Succession" else 0))
            return Anim("compose", n, subs=subs, lag=self.num(lag, n), **{x: k[x] for x in ("run_time", "rate_func") if x in k})
        if name == "LaggedStartMap":
            if len(a) < 2 or not isinstance(a[0], Builtin) or not isinstance(a[1], Mob):
                raise Problem(n, "E-type", "LaggedStartMap(AnimationClass, group) expected")
            subs = [self.animation(a[0].name, [c], {}, n) for c in a[1].children]
            return Anim("compose", n, subs=subs, lag=self.num(k.get("lag_ratio", 0.05), n), **{x: k[x] for x in ("run_time", "rate_func") if x in k})
        if name in ("Restore",):
            if a and isinstance(a[0], Camera):
                return Anim("camera_restore", n, camera=a[0], **k)
            raise Problem(n, "E-unsupported-call", "Restore() is supported for self.camera.frame only", "Animate back explicitly with .animate.move_to(...)")
        if name == "MoveToTarget":
            m = a[0]
            if not isinstance(m, Mob) or "target" not in m.extra:
                raise Problem(n, "E-type", "MoveToTarget() needs mob.generate_target() first")
            return Anim("retarget", n, [m], target=m.extra["target"], **k)
        if name in ("ChangeDecimalToValue",):
            return Anim("decimal", n, [a[0]], value=a[1], **k)
        if name == "FadeToColor":
            self.warn(n, "W-style-animation", "FadeToColor is not animatable in Lyranim; the color stays", "Cross-fade to a recolored copy instead.")
            return Anim("wait", n, run_time=k.get("run_time", 1))
        if name in ("Homotopy", "ApplyPointwiseFunction", "Rotating"):
            raise Problem(n, "E-unsupported-call", f"{name} is not supported", "Use .animate.apply_function(...) for a single deformation, or always_redraw with a ValueTracker.")
        if name == "ApplyFunction":
            raise Problem(n, "E-unsupported-call", "ApplyFunction is not supported", "Use mob.animate.apply_function(lambda p: ...) or a Transform.")
        if name == "ScaleInPlace":
            m = a[0]
            shadow = self.copy(m)
            self.place(shadow, "scale", [a[1]], {}, n)
            return Anim("retarget", n, [m], target=shadow, **k)
        if name == "ApplyMatrix":
            mat, m = a[0], a[1]
            shadow = self.snapshot(m)
            self.apply_matrix(shadow, mat, n)
            return Anim("retarget", n, [m], target=shadow, **k)
        if name == "Rotate":
            m = a[0]
            angle = self.num(a[1] if len(a) > 1 else k.get("angle", math.pi), n)
            shadow = self.copy(m)
            self.place(shadow, "rotate", [angle], {kk: k[kk] for kk in ("about_point",) if kk in k}, n)
            return Anim("retarget", n, [m], target=shadow, rotate=angle, **{x: k[x] for x in ("run_time", "rate_func") if x in k})
        if name == "MoveAlongPath":
            if len(a) < 2 or not isinstance(a[1], Mob) or a[1].kind != "path":
                raise Problem(n, "E-type", "MoveAlongPath(mobject, path) expected")
            return Anim("along", n, [a[0]], route=a[1].item["points"], **k)
        if not a or not isinstance(a[0], Mob):
            raise Problem(n, "E-type", f"{name}() needs a mobject")
        if name in REVEAL:
            if name == "FadeIn" and ("shift" in k or "scale" in k):
                self.info(n, "I-fadein-shift", "FadeIn(shift=/scale=) entrance motion is approximated by a reveal in place")
            return Anim("reveal", n, list(a), how=REVEAL[name], label=name, **{x: k[x] for x in ("run_time", "rate_func", "lag_ratio") if x in k})
        if name in HIDE:
            return Anim("hide", n, list(a), **{x: k[x] for x in ("run_time", "rate_func") if x in k})
        if name in EMPHASIS:
            return Anim("indicate", n, list(a), **{x: k[x] for x in ("run_time", "rate_func") if x in k})
        if name in TRANSFORMS:
            if len(a) < 2 or not isinstance(a[1], Mob):
                raise Problem(n, "E-type", f"{name}(source, target) expected")
            return Anim("transform", n, [a[0], a[1]], how=name, **k)
        raise Problem(n, "E-unsupported-call", f"{name} is not supported")

    def play(self, args, kw, n):
        if not args:
            raise Problem(n, "E-type", "self.play() needs animations")
        base = kw.get("run_time")
        base = 1.0 if base is None else self.num(base, n, "run_time")
        if base < 0:
            raise Problem(n, "E-type", "run_time must be nonnegative")
        rate = self.rate(kw.get("rate_func"), n)
        arc = kw.get("path_arc")
        start = self.time
        end = start
        for a in args:
            if isinstance(a, Proxy):
                a = Anim("proxy", a.node, proxy=a, **a.kw)
            if not isinstance(a, Anim):
                raise Problem(n, "E-type", f"self.play() takes animations, got {type(a).__name__}", "Wrap mobjects in Create(...), FadeIn(...) or use mob.animate.")
            end = max(end, self.schedule(a, start, base, rate, arc, n))
        self.time = end
        return None

    def rate(self, r, n):
        if r is None:
            return None
        if isinstance(r, str) and r in RATE_FUNCS:
            return RATE_FUNCS[r]
        if isinstance(r, Closure):
            self.warn(n, "W-rate-func", "custom rate functions are approximated by smooth")
            return None
        self.warn(n, "W-rate-func", f"rate function {r!r} is approximated by smooth")
        return None

    def schedule(self, a, start, base, rate, arc, n):
        """Apply one animation from ``start``; return its end time."""
        d = a.kw.get("run_time")
        d = base if d is None else self.num(d, a.node, "run_time")
        if a.kw.get("rate_func") is not None:
            rate = self.rate(a.kw["rate_func"], a.node)
        arc = a.kw.get("path_arc", arc)
        if a.kind == "wait":
            return start + d
        if a.kind == "compose":
            subs = a.kw["subs"]
            lag = a.kw["lag"]
            inner = [self.num(s.kw.get("run_time", 1) if isinstance(s, Anim) else s.kw.get("run_time", 1), a.node) for s in subs]
            if not subs:
                return start
            if lag >= 1:
                total = sum(inner)
            else:
                offsets, t = [], 0.0
                for x in inner:
                    offsets.append(t)
                    t += x * lag
                total = max(o + x for o, x in zip(offsets, inner))
            scale = (d / total) if ("run_time" in a.kw and total) else 1.0
            t = start
            end = start
            for i, s in enumerate(subs):
                s_anim = Anim("proxy", s.node, proxy=s, **s.kw) if isinstance(s, Proxy) else s
                s_anim.kw["run_time"] = inner[i] * scale
                begin = t
                stop = self.schedule(s_anim, begin, inner[i] * scale, rate, arc, n)
                end = max(end, stop)
                t = stop if lag >= 1 else begin + inner[i] * scale * lag
            return end
        if a.kind == "reveal":
            mobs = a.mobs
            lag = self.num(a.kw.get("lag_ratio", 0), a.node)
            leaves = [leaf for m in mobs for leaf in m.leaves()]
            if lag and len(leaves) > 1:
                piece = d / (1 + lag * (len(leaves) - 1))
                for i, leaf in enumerate(leaves):
                    self.reveal(leaf, a.kw["how"], start + i * lag * piece, piece, rate, a.node)
            else:
                for leaf in leaves:
                    self.reveal(leaf, a.kw["how"], start, d, rate, a.node)
            if a.kw.get("label") == "FadeIn":
                self.info(a.node, "I-fadein", "FadeIn is rendered as Lyranim's draw-on reveal (there is no fade-in effect)")
            return start + d
        if a.kind == "hide":
            for m in a.mobs:
                for leaf in m.leaves():
                    self.hide(leaf, start, d, rate, a.node)
            return start + d
        if a.kind == "indicate":
            for m in a.mobs:
                for leaf in m.leaves():
                    if not leaf.on:
                        self.reveal(leaf, "create", start, 0, None, a.node)
                    self.effect(leaf, {"kind": "indicate", "start": start, "duration": d}, rate)
            return start + d
        if a.kind == "transform":
            self.transform(a.mobs[0], a.mobs[1], a.kw["how"], start, d, rate, arc if arc is not None else a.kw.get("path_arc"), a.node)
            return start + d
        if a.kind == "along":
            m = a.mobs[0]
            for leaf in m.leaves():
                if not leaf.on:
                    self.reveal(leaf, "create", start, 0, None, a.node)
            route = a.kw["route"]
            for leaf in m.leaves():
                if leaf.item and "at" in leaf.item:
                    self.effect(leaf, {"kind": "along", "start": start, "duration": d, "route": {"points": [list(p) for p in route]}}, rate)
                    leaf.extra["pos"] = list(route[-1])
                elif leaf.item:
                    c = self.canonical(leaf)
                    base = c.item["points"]
                    off = c.extra.get("offset", [0, 0])
                    new = [route[-1][0] - base[0][0], route[-1][1] - base[0][1]]
                    self.warn(a.node, "W-along-path", "MoveAlongPath on a path is approximated by a straight move of its first point")
                    self.effect(leaf, {"kind": "move", "start": start, "duration": d, "to": list(route[-1]), "pathArc": 0}, rate)
                    c.extra["points"] = [[q[0] + new[0] - off[0], q[1] + new[1] - off[1]] for q in self.current(c)["points"]]
                    c.extra["offset"] = new
            return start + d
        if a.kind == "retarget":
            target = a.kw["target"]
            self.retarget(a.mobs[0], target, start, d, rate, arc or 0, a.node)
            return start + d
        if a.kind == "decimal":
            m = a.mobs[0]
            self.restyle(m, "set_value", [a.kw["value"]], {}, a.node, animated=(start, d, rate))
            return start + d
        if a.kind == "camera_restore":
            cam = a.kw["camera"]
            if cam.saved:
                cam.center, cam.width = list(cam.saved[0]), cam.saved[1]
            self.focus_to(cam, start, d, rate)
            return start + d
        if a.kind == "proxy":
            return self.run_proxy(a.kw["proxy"], start, d, rate, arc or 0, a.node)
        raise Problem(a.node, "E-unsupported-call", f"animation kind {a.kind}")

    def run_proxy(self, p, start, d, rate, arc, node):
        target = p.target
        if isinstance(target, Tracker):
            v = target.value
            for name, args, kw, n in p.ops:
                x = self.num(args[0] if args else kw.get("value"), n)
                v = x if name == "set_value" else v + x
            target.keys.append((start, start + d, target.value, v, rate or "smooth"))
            target.value = v
            return start + d
        if isinstance(target, Camera):
            for name, args, kw, n in p.ops:
                self.camera_method(target, name, args, kw, n, instant=False)
            self.focus_to(target, start, d, rate)
            return start + d
        shadow = self.snapshot(target)
        style_ops = []
        for name, args, kw, n in p.ops:
            if name in ("set_color", "set_fill", "set_stroke", "set_opacity", "fade", "set_color_by_tex", "match_color"):
                style_ops.append((name, args, kw, n))
                continue
            if name in ("set_value",) and target.leaf:
                self.restyle(target, "set_value", args, kw, n, animated=(start, d, rate))
                continue
            if name in ("align_to", "match_x", "match_y", "set_x", "set_y", "set_z"):
                args, kw, name = self.normalize_alignment(shadow, name, args, kw, n)
            if name not in ("shift", "move_to", "next_to", "to_edge", "to_corner", "center", "scale", "rotate", "arrange", "flip", "apply_matrix", "apply_function", "scale_to_fit_width", "scale_to_fit_height", "set_width", "set_height", "stretch_to_fit_width"):
                raise Problem(n, "E-unsupported-call", f".animate.{name}() is not supported")
            self.place(shadow, name, args, kw, n)
        for leaf in target.leaves():
            if not self.canonical(leaf).on and leaf.kind != "redraw":
                self.reveal(leaf, "create", start, 0, None, node)
        self.retarget(target, shadow, start, d, rate, arc, node)
        for name, args, kw, n in style_ops:
            self.restyle(target, name, args, kw, n, animated=(start, d))
        return start + d

    def retarget(self, m, shadow, start, d, rate, arc, node):
        """Animate each on-screen leaf of ``m`` to the geometry of ``shadow``."""
        src, dst = [self.canonical(x) for x in m.leaves()], shadow.leaves()
        if len(src) != len(dst):
            raise Problem(node, "E-type", "target has a different number of parts")
        for a, b in zip(src, dst):
            if a.kind == "redraw" or not a.item:
                continue
            ia, ib = a.item, b.item
            if not a.on:
                a.item = ib
                continue
            if "at" in ia:
                cur = a.extra.get("pos", ia["at"])
                if ib["at"] != cur:
                    self.effect(a, {"kind": "move", "start": start, "duration": d, "to": list(ib["at"]), "pathArc": arc or 0}, rate)
                    a.extra["pos"] = list(ib["at"])
                if ia.get("size") != ib.get("size") or ia.get("radius") != ib.get("radius"):
                    self.warn(node, "W-size-animation", "scaling text, math or dots on screen is not animatable in Lyranim; the size stays", "Scale before adding, or Transform into a resized copy.")
            else:
                self.path_to(a, ib["points"], start, d, rate, arc, ia.get("closed"), pointwise=b.extra.get("matrix"))

    def path_to(self, leaf, points, start, d, rate, arc, closed, rigid=True, pointwise=False):
        """Animate a path leaf to absolute ``points``.

        A rigid translation becomes a ``move`` of the whole item, so its
        centre is ``mix(points[0], points[2]) + offset`` in the player. Other
        changes morph. The player adds the accumulated move offset to morph
        geometry, so morph targets are stored relative to that offset.
        """
        a = self.canonical(leaf)
        base = a.item["points"]
        cur = a.extra.get("points", base)
        if points == cur:
            return
        off = a.extra.get("offset", [0, 0])
        delta = translation(cur, points) if rigid else None
        if delta is not None:
            off = [off[0] + delta[0], off[1] + delta[1]]
            to = [base[0][0] + off[0], base[0][1] + off[1]]
            self.effect(a, {"kind": "move", "start": start, "duration": d, "to": to, "pathArc": arc or 0}, rate)
            a.extra["offset"] = off
        else:
            rel = [[p[0] - off[0], p[1] - off[1]] for p in points]
            effect = {"kind": "morph", "start": start, "duration": d, "to": [{"points": rel, "closed": bool(closed)}]}
            if pointwise and len(rel)==len(base):
                effect["pointwise"] = True
            self.effect(a, effect, rate)
        a.extra["points"] = [list(p) for p in points]

    def transform(self, a, b, how, start, d, rate, arc, node):
        if how in ("CyclicReplace",):
            raise Problem(node, "E-unsupported-call", "CyclicReplace is not supported", "Move each object with .animate.move_to(...).")
        copy_source = how == "TransformFromCopy"
        if copy_source:
            a = self.copy(a)
            a.on = False
            for leaf, orig in zip(a.leaves(), a.leaves()):
                leaf.on = False
                leaf.removed = False
            for leaf in a.leaves():
                self.reveal(leaf, "create", start, 0, None, node)
        la, lb = [self.canonical(x) for x in a.leaves()], b.leaves()
        for leaf in la:
            if not leaf.on and leaf.kind != "redraw":
                self.reveal(leaf, "create", start, 0, None, node)
        if len(la) == 1 and len(lb) == 1 and la[0].kind == "tex" and lb[0].kind == "tex":
            src, dst = la[0], lb[0]
            eff = {"kind": "match", "start": start, "duration": d, "tex": dst.item["value"], "pathArc": arc if arc is not None else (0.5 if how == "TransformMatchingTex" else 0), "trail": False}
            if how in ("TransformMatchingTex", "TransformMatchingShapes"):
                eff["unmatched"] = "fade"
            self.effect(src, eff, rate)
            cur = src.extra.get("pos", src.item["at"])
            if dst.item["at"] != cur:
                self.effect(src, {"kind": "move", "start": start, "duration": d, "to": list(dst.item["at"])}, rate)
                src.extra["pos"] = list(dst.item["at"])
            if dst.item.get("color", "ink") != src.item.get("color", "ink"):
                self.warn(node, "W-style-animation", f"{how} keeps the source color ({src.item.get('color', 'ink')}); the target color {dst.item.get('color')} is not animatable", "Give both formulas the same color, or color terms with separate objects.")
            if abs(dst.item.get("size", 40) - src.item.get("size", 40)) > 1e-6:
                self.warn(node, "W-size-animation", f"{how} keeps the source font size; the target size differs")
            self.alias(b, a, how)
            return
        if len(la) == len(lb) and all(x.kind == "path" and y.kind == "path" for x, y in zip(la, lb)):
            for src, dst in zip(la, lb):
                self.path_to(src, self.current(dst)["points"], start, d, rate, arc, dst.item.get("closed"), rigid=False)
                if dst.item.get("color") != src.item.get("color"):
                    self.warn(node, "W-style-animation", f"{how} keeps the source stroke color; the target color is not animatable")
            self.alias(b, a, how)
            return
        if len(la) == len(lb) and all(x.kind == y.kind and x.kind in ("dot", "text") for x, y in zip(la, lb)):
            for src, dst in zip(la, lb):
                if src.kind == "text" and src.item["value"] != dst.item["value"]:
                    break
            else:
                for src, dst in zip(la, lb):
                    cur = src.extra.get("pos", src.item["at"])
                    if dst.item["at"] != cur:
                        self.effect(src, {"kind": "move", "start": start, "duration": d, "to": list(dst.item["at"]), "pathArc": arc or 0}, rate)
                        src.extra["pos"] = list(dst.item["at"])
                self.alias(b, a, how)
                return
        # Different shapes: cross-fade (the honest approximation).
        self.info(node, "I-crossfade", f"{how} between different kinds of objects is rendered as a cross-fade")
        for leaf in la:
            if leaf.kind == "redraw" or leaf.on:
                self.hide(leaf, start, d, rate, node, quiet=True)
        for leaf in lb:
            self.reveal(leaf, "write" if leaf.kind in ("tex", "text") else "create", start, d, rate, node)
        if how not in ("Transform", "TransformFromCopy", "ClockwiseTransform", "CounterclockwiseTransform"):
            return
        # Transform keeps the source name on screen: point it at the target leaves.
        if a.leaf and len(lb) == 1:
            a.extra["alias_of"] = lb[0]
        else:
            a.kind, a.children = "group", list(lb)

    def alias(self, b, a, how):
        """After a transform the target name refers to the moved source object."""
        b.extra["alias_of"] = a
        for leaf_b, leaf_a in zip(b.leaves(), a.leaves()):
            leaf_b.item = leaf_a.item
            leaf_b.on = leaf_a.on
            leaf_b.extra["alias_of"] = leaf_a
            if leaf_a.extra.get("pos") is not None:
                leaf_b.extra["pos"] = leaf_a.extra["pos"]
            if "points" in leaf_a.extra:
                leaf_b.extra["points"] = leaf_a.extra["points"]
            if "offset" in leaf_a.extra:
                leaf_b.extra["offset"] = leaf_a.extra["offset"]

    # ------------------------------------------------------- item effects
    def canonical(self, leaf):
        seen = set()
        while "alias_of" in leaf.extra and id(leaf) not in seen:
            seen.add(id(leaf))
            leaf = leaf.extra["alias_of"]
        return leaf

    def effect(self, leaf, eff, rate=None):
        leaf = self.canonical(leaf)
        if rate and rate != "smooth":
            eff["ease"] = rate
        if leaf.kind == "redraw":
            leaf.extra.setdefault("effects", []).append(eff)
        else:
            leaf.item.setdefault("effects", []).append(eff)

    def reveal(self, leaf, how, start, d, rate, node):
        leaf = self.canonical(leaf)
        if leaf.on:
            return
        if leaf.removed:
            fresh = self.copy(leaf)
            if fresh.item:
                pos = leaf.extra.get("pos")
                if pos is not None:
                    fresh.item["at"] = list(pos)
                if "points" in leaf.extra:
                    fresh.item["points"] = [list(p) for p in leaf.extra["points"]]
                fresh.item.pop("effects", None)
            fresh.extra.pop("pos", None)
            fresh.extra.pop("points", None)
            fresh.extra.pop("offset", None)
            fresh.extra.pop("effects", None)
            fresh.name = leaf.name
            leaf.extra["alias_of"] = fresh
            leaf = fresh
        leaf.on = True
        leaf.removed = False
        if leaf.kind == "redraw":
            leaf.extra["added"] = start
            self.redraws.append(leaf)
        if leaf not in self.order:
            self.order.append(leaf)
            leaf.extra["emitted"] = leaf.item
        kind = "write" if (leaf.item or {}).get("kind") in ("tex", "text") else "create"
        if how == "create" and kind == "write":
            kind = "write"
        self.effect(leaf, {"kind": kind, "start": start, "duration": d}, rate)

    def hide(self, leaf, start, d, rate, node, quiet=False):
        leaf = self.canonical(leaf)
        if not leaf.on:
            if not quiet:
                self.info(node, "I-not-on-screen", "an object that is not on screen was faded out; nothing to do")
            return
        self.effect(leaf, {"kind": "fade", "start": start, "duration": d}, rate)
        leaf.on = False
        leaf.removed = True
        if leaf.kind == "redraw":
            leaf.extra["removed"] = start + d

    # ------------------------------------------------------- redraw
    def make_redraw(self, m, n, **extra):
        # Probe first. An unsupported callback leaves the original intact.
        base = self.snapshot(m)
        base.item.pop("effects", None)
        temp = Mob("redraw", node=n, base=base, **extra)
        probe = self.redraw_value(temp, self.time)
        if m.on:
            old = self.copy(m)
            if all(e["start"] == self.time and not e["duration"] for e in old.item.get("effects", ())):
                self.order.remove(m)
            else:
                old.on = True
                old.extra["emitted"] = old.item
                self.order[self.order.index(m)] = old
                self.hide(old, self.time, 0, None, n)
            m.on = False
        else:
            old = None
        m.kind, m.item = "redraw", None
        m.extra = dict(temp.extra, probe=probe, line=m.extra.get("line", n.lineno))
        if old:
            self.reveal(m, "create", self.time, 0, None, n)

    def redraw_value(self, m, t):
        saved = self.sampling, self.sample_serial
        self.sampling = self.time if t is None else t
        self.sample_serial = Mob._serial
        try:
            args = [self.copy(m.extra["base"])] if "base" in m.extra else []
            if "number" in m.extra:
                v = args[0]
                x = self.method(m.extra["number"], "get_value", [], {}, m.node)
                v.item["value"] = _decimal(x, m.extra["places"])
            else:
                v = self.call_closure(m.extra["fn"], args, {}, m.node)
        finally:
            self.sampling, self.sample_serial = saved
        if not isinstance(v, Mob):
            raise Problem(m.node, "E-type", "always_redraw() must return a mobject")
        return v

    def bake_redraw(self, m, end):
        added = m.extra.get("added", 0.0)
        stop = min(m.extra.get("removed", end), m.extra.get("freeze", end))
        self.reads = set()
        try:
            self.redraw_value(m, added)
            deps = set(self.reads)
        finally:
            self.reads = None
        spans = []
        for dep in deps:
            if isinstance(dep, Tracker):
                spans += [(s, e) for s, e, *_ in dep.keys if e > added and s < stop]
            elif isinstance(dep, Mob):
                for e in (dep.item or {}).get("effects", []):
                    if e["kind"] in ("move", "along") and e["start"] + e["duration"] > added and e["start"] < stop:
                        spans.append((e["start"], e["start"] + e["duration"]))
        if spans:
            t0 = max(added, min(s for s, _ in spans))
            t1 = min(stop, max(e for _, e in spans))
        else:
            t0 = t1 = added
        if t1 <= t0:
            frames = [self.primitives(self.redraw_value(m, t0), m)]
            t1 = t0
        else:
            count = int(min(REDRAW_MAX_FRAMES, max(2, math.ceil((t1 - t0) * REDRAW_FPS))))
            frames = [self.primitives(self.redraw_value(m, t0 + (t1 - t0) * i / count), m) for i in range(count + 1)]
        item = {"kind": "redraw", "frames": frames, "range": [0, 1], "timing": {"start": t0, "duration": t1 - t0, "ease": "linear"}}
        if m.extra.get("effects"):
            item["effects"] = m.extra["effects"]
        m.item = item
        if spans and any(isinstance(dep, Mob) for dep in deps):
            self.info(m.node, "I-redraw-sampled", f"always_redraw is sampled at {REDRAW_FPS} fps between {t0:g} s and {t1:g} s from the positions it reads")
        return item

    def primitives(self, v, owner):
        out = []
        for leaf in v.leaves():
            if leaf.kind == "redraw":
                raise Problem(owner.node, "E-type", "always_redraw cannot nest another always_redraw")
            it = copy.deepcopy(leaf.item)
            it.pop("effects", None)
            it.pop("id", None)
            out.append(it)
        if not out:
            raise Problem(owner.node, "E-type", "always_redraw() returned an empty group")
        return out

    # ------------------------------------------------------- top level
    def find_scene(self, tree):
        scenes = []
        for x in tree.body:
            if not isinstance(x, ast.ClassDef):
                continue
            bases = {b.id if isinstance(b, ast.Name) else (b.attr if isinstance(b, ast.Attribute) else "") for b in x.bases}
            if bases & (SCENE_BASES | set(UNSUPPORTED_BASES)) or any(b.endswith("Scene") for b in bases):
                scenes.append((x, bases))
        if self.scene_name is not None:
            picked = [s for s in scenes if s[0].name == self.scene_name]
            if not picked:
                names = ", ".join(s[0].name for s in scenes) or "none"
                raise Problem(None, "E-scene-select", f"no Scene class named {self.scene_name!r} (found: {names})")
            scenes = picked
        if len(scenes) != 1:
            names = ", ".join(s[0].name for s in scenes) or "none"
            raise Problem(None, "E-scene-select", f"select exactly one Scene class (found: {names})", "Pass scene='Name' or --scene Name.")
        return scenes[0]

    def module_constants(self, tree, scene_node):
        env = self.globals
        for x in tree.body:
            if isinstance(x, (ast.Import, ast.ImportFrom)):
                mod = x.module if isinstance(x, ast.ImportFrom) else ",".join(a.name for a in x.names)
                if mod and not mod.startswith(("manim", "numpy", "math")):
                    self.info(x, "I-import", f"import of {mod!r} is ignored; nothing is imported")
                continue
            if isinstance(x, ast.Assign) and len(x.targets) == 1 and isinstance(x.targets[0], ast.Name):
                try:
                    env[x.targets[0].id] = self.ev(x.value, env)
                except Problem as p:
                    self.info(x, "I-module-constant", f"module-level `{x.targets[0].id}` could not be evaluated ({p.message}) and was skipped")
            elif isinstance(x, ast.FunctionDef):
                env[x.name] = self.closure(x, env)
            elif isinstance(x, ast.ClassDef) or (isinstance(x, ast.Expr) and isinstance(x.value, ast.Constant)):
                continue
            elif isinstance(x, (ast.If,)) and ast.unparse(x.test).replace("'", '"') == '__name__ == "__main__"':
                continue
            elif isinstance(x, ast.Assign) and isinstance(x.targets[0], ast.Attribute) and isinstance(x.targets[0].value, ast.Name) and x.targets[0].value.id == "config":
                self.info(x, "I-config", "config settings are ignored; Lyranim themes set the palette and size")
            else:
                self.info(x, "I-top-level", "top-level statements outside the Scene class are not executed")

    def translate(self):
        try:
            if not isinstance(self.source, str) or len(self.source.encode("utf-8")) > MAX_BYTES:
                raise Problem(None, "E-size", "Scene over 200 KB")
            try:
                tree = ast.parse(self.source)
            except SyntaxError as e:
                self.diag.add("error", None, "E-syntax", f"Python syntax error: {e.msg}", line=e.lineno or 0)
                return self.result(None, None)
            scene, bases = self.find_scene(tree)
        except Problem as p:
            self.diag.add("error", p.node, p.code, p.message, p.hint, line=0)
            return self.result(None, None)
        for b in bases & set(UNSUPPORTED_BASES):
            self.diag.add("error", scene, "E-3d" if "3D" in b or "ThreeD" in b else "E-scene-base", f"{b} is not translated", UNSUPPORTED_BASES[b])
            return self.result(None, scene.name)
        self.module_constants(tree, scene)
        construct = None
        for x in scene.body:
            if isinstance(x, ast.FunctionDef):
                if x.name == "construct":
                    construct = x
                else:
                    self.methods[x.name] = self.closure(_drop_self(x), self.globals)
            elif isinstance(x, ast.Assign):
                try:
                    for t in x.targets:
                        if isinstance(t, ast.Name):
                            self.self_attrs[t.id] = self.ev(x.value, self.globals)
                except Problem as p:
                    self.diag.add("error", p.node, p.code, p.message, p.hint)
        if construct is None:
            self.diag.add("error", scene, "E-no-construct", f"{scene.name} is missing construct(self)")
            return self.result(None, scene.name)
        env = ChainEnv({}, self.globals)
        env["self"] = SelfRef()
        self.globals["self"] = env["self"]
        self.run(construct.body, env)
        try:
            tape = self.finish(scene.name)
        except Problem as p:
            self.diag.add("error", p.node, p.code, p.message, p.hint)
            tape = None
        except (ArithmeticError, ValueError, RecursionError, TypeError, IndexError, KeyError, AttributeError) as e:
            self.diag.add("error", scene,"E-updater",f"Sampling failed: {e}")
            tape = None
        return self.result(tape, scene.name)

    def finish(self, title):
        end = self.time
        items = []
        names = set()
        lines = {}
        for leaf in self.order:
            if leaf.kind == "redraw":
                item = self.bake_redraw(leaf, end)
            else:
                item = leaf.extra.get("emitted") or leaf.item
            if item in items:
                continue
            if leaf.name and "id" not in item:
                base = re.sub(r"[^A-Za-z0-9_-]", "-", leaf.name)
                if not re.match(r"[A-Za-z]", base):
                    base = "m-" + base
                base = base[:72]
                ident, k = base, 2
                while ident in names:
                    ident, k = f"{base}-{k}", k + 1
                names.add(ident)
                item["id"] = ident
                lines[ident] = leaf.extra.get("line", getattr(leaf.node, "lineno", 0))
            items.append(item)
        self.check_collisions(items, lines)
        last = max([end] + [e["start"] + e["duration"] for it in items for e in it.get("effects", [])] + [f["start"] + f["duration"] for f in self.focus])
        block = {"id": "main", "start": 0, "height": 540, "items": tidy(items)}
        if self.loupe:
            block["loupe"] = tidy(self.loupe)
        if self.focus:
            block["focus"] = tidy(self.focus)
        tape = {"version": 1, "title": title, "duration": r6(last) or 1, "blocks": [block]}
        tape["metadata"] = {"generator": "lyranim.from_manim", "manim": {"scene": title, "lines": lines}}
        return tape

    def check_collisions(self, items, lines):
        boxes = []
        for it in items:
            if it.get("kind") not in ("tex", "text"):
                continue
            w, h = text_box(it)
            for e in it.get("effects", []):
                if e["kind"] == "match":
                    w = max(w, text_box(dict(it, value=e["tex"]))[0])
            shown = min([e["start"] for e in it.get("effects", []) if e["kind"] in ("write", "create")] or [0])
            hidden = min([e["start"] + e["duration"] for e in it.get("effects", []) if e["kind"] == "fade"] or [math.inf])
            stops = sorted({shown} | {e["start"] + e["duration"] for e in it.get("effects", []) if e["kind"] in ("move", "along")})
            boxes.append((it, w, h, shown, hidden, stops))
        for i in range(len(boxes)):
            for j in range(i + 1, len(boxes)):
                a, b = boxes[i], boxes[j]
                lo, hi = max(a[3], b[3]), min(a[4], b[4])
                if lo >= hi:
                    continue
                for t in sorted({lo} | {s for s in a[5] + b[5] if lo <= s < hi}):
                    pa, pb = position_at(a[0], t), position_at(b[0], t)
                    ox = min(pa[0] + a[1] / 2, pb[0] + b[1] / 2) - max(pa[0] - a[1] / 2, pb[0] - b[1] / 2)
                    oy = min(pa[1] + a[2] / 2, pb[1] + b[2] / 2) - max(pa[1] - a[2] / 2, pb[1] - b[2] / 2)
                    if ox > 0 and oy > 0 and ox * oy > 0.15 * min(a[1] * a[2], b[1] * b[2]):
                        na, nb = a[0].get("id", a[0]["value"][:20]), b[0].get("id", b[0]["value"][:20])
                        line = lines.get(b[0].get("id"), 0)
                        self.diag.add(
                            "warning",
                            None,
                            "W-collision",
                            f"estimated overlap between `{na}` and `{nb}` at {t:g} s",
                            "Position one with next_to/to_edge/shift, or fade the other out first. The browser audit (npm run audit) is authoritative.",
                            line=line,
                        )
                        break

    def result(self, tape, scene):
        return TranslationResult(tape=tape, diagnostics=self.diag.sorted(), scene=scene)


class SelfRef:
    pass


class CameraRef:
    pass


class ChainEnv(dict):
    """Local scope with lookups that fall through to an enclosing scope."""

    def __init__(self, local, parent):
        super().__init__(local)
        self.parent = parent

    def __contains__(self, key):
        return dict.__contains__(self, key) or key in self.parent

    def __getitem__(self, key):
        if dict.__contains__(self, key):
            return dict.__getitem__(self, key)
        return self.parent[key]


def _drop_self(fn):
    clone = copy.copy(fn)
    clone.args = copy.copy(fn.args)
    if clone.args.args and clone.args.args[0].arg == "self":
        clone.args.args = clone.args.args[1:]
    return clone


def scalar(v):
    return v is None or isinstance(v, (bool, int, float, str))


def flat(v, what):
    """Accept scalars and flat sequences of scalars; refuse nesting before any deep work."""
    if scalar(v):
        return v
    if isinstance(v, (list, tuple)) and len(v) <= MAX_SEQ and all(scalar(x) for x in v):
        return v
    raise ValueError(f"{what} accepts numbers, strings and flat lists of them")


def numbers(values, what):
    values = list(values)
    if not all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in values):
        raise ValueError(f"{what} is supported for numbers only")
    return values


def tex_mode(text):
    """Manim's Tex is LaTeX text mode; KaTeX needs math mode. Wrap text runs."""
    parts = re.split(r"(?<!\\)\$", text)
    out = []
    for i, part in enumerate(parts):
        if i % 2:
            out.append(part)
        elif part:
            out.append("\\text{" + part + "}")
    return "".join(out) or "\\text{}"


def text_box(item):
    size = item.get("size", 40 if item["kind"] == "tex" else 18)
    if item["kind"] == "tex":
        w, h = tex_extent(item["value"])
        return w * size * 0.62, h * size * 1.15
    lines = item["value"].split("\n")
    return max(len(s) for s in lines) * size * 0.55, len(lines) * size * 1.25


def position_at(item, t):
    pos = list(item["at"])
    for e in item.get("effects", []):
        if e["start"] > t:
            continue
        k = 1.0 if not e["duration"] else ease(e.get("ease"), (t - e["start"]) / e["duration"])
        if e["kind"] == "move":
            pos = arc_mix(pos, e["to"], k, e.get("pathArc", 0)) if k < 1 else list(e["to"])
        elif e["kind"] == "along":
            pos = along_polyline(e["route"]["points"], k)
    return pos


def along_polyline(pts, k):
    if len(pts) == 1:
        return list(pts[0])
    seg = [math.dist(a, b) for a, b in zip(pts, pts[1:])]
    goal = min(max(k, 0), 1) * sum(seg)
    for (a, b), s in zip(zip(pts, pts[1:]), seg):
        if goal <= s:
            u = goal / s if s else 0
            return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]
        goal -= s
    return list(pts[-1])


def densify(pts, per):
    out = []
    for a, b in zip(pts, pts[1:]):
        for i in range(per):
            out.append([a[0] + (b[0] - a[0]) * i / per, a[1] + (b[1] - a[1]) * i / per])
    out.append(list(pts[-1]))
    return out


def arc_points(a, b, theta, steps=48):
    return [arc_mix(a, b, i / steps, theta) for i in range(steps + 1)]


def intersect(a, b, c, d):
    den = (a[0] - b[0]) * (c[1] - d[1]) - (a[1] - b[1]) * (c[0] - d[0])
    if abs(den) < 1e-12:
        return None
    t = ((a[0] - c[0]) * (c[1] - d[1]) - (a[1] - c[1]) * (c[0] - d[0])) / den
    return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]


def far_dir(o, pts):
    p = max((pts[0], pts[-1]), key=lambda q: math.dist(q, o))
    d = math.dist(p, o) or 1
    return [(p[0] - o[0]) / d, (p[1] - o[1]) / d]


def nice_step(lo, hi):
    raw = (hi - lo) / 8
    mag = 10 ** math.floor(math.log10(raw))
    return next(m * mag for m in (1, 2, 5, 10) if m * mag >= raw)


def safe_range_float(a, c=None, s=1):
    if c is None:
        a, c = 0, a
    n = math.ceil((c - a) / s) if s else 0
    if n > MAX_SEQ or s == 0:
        raise ValueError("arange too long")
    return [a + i * s for i in range(max(0, n))]


def self_interp(a, b, t):
    if isinstance(a, (list, tuple)):
        return Vec(x + (y - x) * t for x, y in zip(a, b))
    return a + (b - a) * t


# --------------------------------------------------------------------------
# Public entry points
# --------------------------------------------------------------------------


def translate(source, scene=None):
    """Lenient translation: skip unsupported statements, report diagnostics.

    Returns a :class:`TranslationResult` whose ``tape`` is ``None`` only when
    nothing could be translated (syntax error, no or ambiguous Scene).
    """
    if not isinstance(source, str) or len(source.encode("utf-8")) > MAX_BYTES:
        raise ValueError("Scene over 200 KB")
    return Translator(source, scene).translate()


def convert(source, scene_name=None):
    """Strict translation used by ``from_manim`` and the npm CLI.

    Raises ``ValueError`` listing every error with its line number.
    """
    result = translate(source, scene_name)
    errors = result.errors
    if errors or result.tape is None:
        lines = "\n".join(format_diagnostic(d) for d in errors) or "nothing to translate"
        raise ValueError(f"Unsupported ManimCE input ({len(errors)} error(s)):\n{lines}")
    return result.tape


def main():
    data = sys.stdin.read(MAX_BYTES + 1)
    try:
        tape = convert(data, sys.argv[1] if len(sys.argv) > 1 else None)
    except ValueError as e:
        print(str(e), file=sys.stderr)
        sys.exit(1)
    print(json.dumps(tape, allow_nan=False))


if __name__ == "__main__":
    main()
