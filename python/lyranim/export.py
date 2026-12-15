"""Standalone exports that need no browser: TikZ, HTML and TypeScript.

``to_tikz`` evaluates one frame of the active block in Python with the same
effect rules as ``atTime`` in ``src/tape.ts`` and writes a ``standalone``
LaTeX document using the browser exporter's conventions (``x=.75bp``,
``y=-.75bp``: one unit is one CSS pixel, y down).

Constructive models expand natively. Automatic labels use estimated boxes
and visible obstacles across the active block. Fixed text stays at its
anchor. Other models (e.g. crystals) leave a ``%`` comment naming the model.
For a measured, model-complete frame run
``lyranim to-tikz scene.json`` from the npm package.

Security: tapes may come from anyone. Plain text is escaped and math must
pass an allowlist of control words (:data:`SAFE_MATH_MACROS`), so an exported
document cannot read files or run commands. Still compile exports without
``-shell-escape``, as you would any untrusted LaTeX.
"""

from __future__ import annotations

import json
import math
import re
from html import escape
from pathlib import Path
from typing import Any, Dict, List, Mapping, Optional, Sequence, Union
from urllib.parse import urlsplit

from .validate import THEMES, validate_tape
from ._num import total

__all__ = [
    "AUTOLOAD_URL",
    "to_tikz",
    "standalone_html",
    "notebook_iframe",
    "typescript_module",
    "latex_text",
]

AUTOLOAD_URL = "https://parvardi.github.io/lyranim/lyranim-autoload.global.js"

_GLYPHS = {
    "\\": "\\textbackslash{}",
    "~": "\\textasciitilde{}",
    "^": "\\textasciicircum{}",
    "−": "$-$",
    "×": "$\\times$",
    "→": "$\\to$",
    "↦": "$\\mapsto$",
    "·": "$\\cdot$",
    "π": "$\\pi$",
    "≤": "$\\leq$",
    "≥": "$\\geq$",
    "∞": "$\\infty$",
    "√": "$\\surd$",
    "∈": "$\\in$",
    "⊢": "$\\vdash$",
    "∀": "$\\forall$",
    "∃": "$\\exists$",
    "✓": "$\\checkmark$",
    "•": "$\\bullet$",
}
#: Control words allowed in exported math. The browser exporter gets an
#: implicit allowlist from KaTeX's parser; Python has no KaTeX, so this list
#: is explicit. Anything else (``\input``, ``\write18``, ``\csname``, ``\def``,
#: ``\catcode``, ``\@...``) is rejected rather than escaped.
SAFE_MATH_MACROS = frozenset(
    """
    alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa lambda mu nu xi pi varpi
    rho varrho sigma varsigma tau upsilon phi varphi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma
    Upsilon Phi Psi Omega aleph hbar ell wp Re Im partial nabla infty emptyset varnothing forall exists nexists
    neg lnot top bot angle triangle square Box Diamond checkmark dagger ddagger S P
    frac dfrac tfrac binom dbinom tbinom sqrt sum prod coprod int iint iiint oint bigcup bigcap bigoplus bigotimes
    bigvee bigwedge lim limsup liminf sup inf max min arg det dim gcd deg hom ker exp log ln lg sin cos tan cot sec
    csc arcsin arccos arctan sinh cosh tanh coth Pr mod bmod pmod
    left right big Big bigg Bigg bigl bigr Bigl Bigr middle
    cdot cdots ldots dots vdots ddots times div pm mp ast star circ bullet oplus ominus otimes oslash odot setminus
    cap cup sqcap sqcup vee wedge land lor uplus wr amalg
    le leq ge geq ne neq lt gt ll gg equiv approx sim simeq cong propto asymp doteq prec succ preceq succeq
    subset supset subseteq supseteq subsetneq supsetneq in notin ni owns mid nmid parallel perp vdash dashv models
    to gets mapsto implies impliedby iff leftarrow rightarrow leftrightarrow Leftarrow Rightarrow Leftrightarrow
    longrightarrow longleftarrow longmapsto Longrightarrow Longleftarrow Longleftrightarrow uparrow downarrow
    hookrightarrow hookleftarrow twoheadrightarrow rightharpoonup leftharpoonup rightleftharpoons nearrow searrow
    langle rangle lceil rceil lfloor rfloor lvert rvert lVert rVert vert Vert backslash
    hat widehat tilde widetilde bar overline underline vec dot ddot acute grave breve check overbrace underbrace
    overrightarrow overleftarrow stackrel overset underset cancel bcancel xcancel boxed
    mathrm mathbf mathit mathsf mathtt mathcal mathbb mathfrak mathscr boldsymbol operatorname text textrm textbf
    textit textsf texttt displaystyle textstyle scriptstyle scriptscriptstyle
    quad qquad enspace thinspace negthinspace hspace phantom hphantom vphantom
    begin end matrix pmatrix bmatrix Bmatrix vmatrix Vmatrix cases aligned align gathered array substack
    color textcolor not prime therefore because colon
    """.split()
)
_HTML_MARKERS = re.compile(r"\\html(?:Id|Class|Data|Style)\{[^{}]*\}")
#: Environments allowed after ``\begin``/``\end``. Others (``filecontents``,
#: ``verbatimwrite`` ...) can write files when the document is compiled.
SAFE_ENVIRONMENTS = frozenset(
    "matrix pmatrix bmatrix Bmatrix vmatrix Vmatrix smallmatrix cases dcases aligned alignedat gathered array split".split()
)


def latex_text(v: str) -> str:
    """Escape plain text for LaTeX, like ``latexText`` in the TS exporter."""
    return re.sub(r"[\\&$#%_{}~^−×→↦·π≤≥∞√∈⊢∀∃✓•]", lambda m: _GLYPHS.get(m.group(0), "\\" + m.group(0)), v)


def _math(source: str) -> str:
    """Return math safe to place inside ``$...$`` in an exported document.

    KaTeX-only ``\\htmlId{..}{x}`` markers become ``{x}``. Every control word
    must be on :data:`SAFE_MATH_MACROS`; ``^^`` escapes, ``$``, ``@`` macros
    and parameter characters are rejected. Comments are removed.
    """
    s = _HTML_MARKERS.sub("", source)
    s = re.sub(r"(?<!\\)%[^\n]*", "", s)
    if "^^" in s or re.search(r"(?<!\\)[$#]", s) or "\\@" in s:
        raise ValueError("Unsafe TeX: ^^, $, # and \\@ are not allowed in exported math")
    for word in re.findall(r"\\([A-Za-z@]+)", s):
        if word not in SAFE_MATH_MACROS:
            raise ValueError(f"Unsafe TeX command \\{word}: not on the TikZ export allowlist")
    envs = list(re.finditer(r"\\(begin|end)(?![A-Za-z])", s))
    for m in envs:
        name = re.match(r"\s*\{([A-Za-z]+)\}", s[m.end() :])
        if not name or name.group(1) not in SAFE_ENVIRONMENTS:
            raise ValueError(f"Unsafe TeX environment after \\{m.group(1)}: only {', '.join(sorted(SAFE_ENVIRONMENTS))}")
    return s


def _r(x: float) -> str:
    v = round(x * 1000) / 1000
    return str(int(v)) if v == int(v) else repr(v)


def _coord(p: Sequence[float]) -> str:
    return f"({_r(p[0])},{_r(p[1])})"


def _clamp(x: float) -> float:
    return min(max(x, 0.0), 1.0)


def _smooth(t: float) -> float:
    return t * t * t * (10 + t * (6 * t - 15))


def _bezier(*ordinates: float):
    def rate(t: float) -> float:
        v = list(ordinates)
        for n in range(len(v) - 1, 0, -1):
            for i in range(n):
                v[i] = v[i] + (v[i + 1] - v[i]) * t
        return v[0]

    return rate


def _there_and_back(t: float) -> float:
    return _smooth(1 - abs(2 * t - 1))


#: Port of ``rates`` in ``src/easing.ts``.
RATES = {
    "linear": lambda t: t,
    "smooth": _smooth,
    "thereAndBack": _there_and_back,
    "rushInto": lambda t: 2 * _smooth(t / 2),
    "rushFrom": lambda t: 2 * _smooth(0.5 + t / 2) - 1,
    "runningStart": _bezier(0, 0, -0.45, 0.4, 1, 1),
    "wiggle": lambda t: _there_and_back(t) * math.sin(6 * math.pi * t),
    "spring": lambda t: (1 - (1 + 9 * t) * math.exp(-9 * t)) / (1 - 10 * math.exp(-9)),
}


def ease(e: Any, t: float) -> float:
    """Evaluate a tape easing (a name or Bézier ordinates) at clamped ``t``."""
    rate = _bezier(*e) if isinstance(e, list) else RATES[e or "smooth"]
    return rate(_clamp(t))


def _progress(t: float, e: Mapping[str, Any]) -> float:
    if not e["duration"]:
        return ease(e.get("ease"), 1.0 if t >= e["start"] else 0.0)
    return ease(e.get("ease"), (t - e["start"]) / e["duration"])


def _arc_mix(a, b, t, theta=0.0):
    if abs(theta) < 1e-6 or (a[0] == b[0] and a[1] == b[1]):
        return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
    d = [b[0] - a[0], b[1] - a[1]]
    h = 1 / (2 * math.tan(theta / 2))
    perp = lambda v: [-v[1], v[0]]  # noqa: E731
    mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
    pd = perp(d)
    c = [mid[0] + pd[0] * h, mid[1] + pd[1] * h]
    v = [a[0] - c[0], a[1] - c[1]]
    pv = perp(v)
    co, si = math.cos(theta * t), math.sin(theta * t)
    return [c[0] + v[0] * co + pv[0] * si, c[1] + v[1] * co + pv[1] * si]


def _route_at(points, k):
    if len(points) == 1:
        return list(points[0])
    lengths = [math.dist(a, b) for a, b in zip(points, points[1:])]
    whole = total(lengths) or 1
    goal = _clamp(k) * whole
    for (a, b), seg in zip(zip(points, points[1:]), lengths):
        if goal <= seg:
            u = goal / seg if seg else 0
            return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]
        goal -= seg
    return list(points[-1])


def _focus(item, theme, t):
    if item["kind"] != "text" or item.get("family") != "mono":
        return item
    for e in item.get("effects", []):
        if e["kind"] == "indicate" and e["start"] <= t < e["start"] + e["duration"]:
            k = min(1, 3 * math.sin(math.pi * _progress(t, e)))
            color = item.get("color", "ink")
            if isinstance(color, dict):
                color = color["dark" if theme == "obsidian-cinema" else "light"]
            first, last = THEMES[theme].get(color, color), THEMES[theme]["amber"]
            rgb = "#"
            for i in (1, 3, 5):
                a, b = int(first[i : i + 2], 16), int(last[i : i + 2], 16)
                rgb += format(math.floor(a + (b - a) * k + 0.5), "02x")
            return dict(item, color=rgb)
    return item


def _state(item: Mapping[str, Any], t: float) -> Dict[str, Any]:
    scale = 1.0
    alpha, draw, offset = item.get("opacity", 1), 1.0, [0.0, 0.0]
    origin = item.get("at") or (item.get("points") or [[0, 0]])[0]
    value, geometry = item.get("value"), None
    for e in item.get("effects", []):
        k = _progress(t, e)
        kind = e["kind"]
        if kind in ("write", "create"):
            draw *= _clamp(k)
        elif kind == "fade":
            alpha *= 1 - _clamp(k)
        elif kind == "along" and t >= e["start"]:
            p = _route_at(e["route"]["points"], k)
            offset = [p[0] - origin[0], p[1] - origin[1]]
        elif kind == "move" and t >= e["start"]:
            scale += (e.get("scale", scale) - scale) * _clamp(k)
            here = [origin[0] + offset[0], origin[1] + offset[1]]
            p = _arc_mix(here, e["to"], _clamp(k), e.get("pathArc", 0))
            offset = [p[0] - origin[0], p[1] - origin[1]]
        elif kind == "match" and t >= e["start"] + e["duration"]:
            value = e["tex"]
        elif kind == "morph" and t >= e["start"] + e["duration"]:
            geometry = e["to"]
        elif kind == "morph" and e.get("pointwise") and t >= e["start"]:
            source = (geometry or [item])[0]["points"]
            target = e["to"][0]
            geometry = [dict(target, points=[_arc_mix(p, q, _clamp(k)) for p, q in zip(source, target["points"])])]
    return {"scale": scale, "alpha": alpha, "draw": draw, "offset": offset, "value": value, "geometry": geometry}


def _prefix(points: Sequence[Sequence[float]], k: float) -> List[List[float]]:
    if k >= 1 or len(points) < 2:
        return [list(p) for p in points]
    lengths = [math.dist(a, b) for a, b in zip(points, points[1:])]
    goal = k * total(lengths)
    out = [list(points[0])]
    for (a, b), seg in zip(zip(points, points[1:]), lengths):
        if goal >= seg:
            out.append(list(b))
            goal -= seg
            continue
        u = goal / seg if seg else 0
        out.append([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u])
        break
    return out


def _strokes(item, st):
    """Yield the visible path outlines used for both placement and drawing."""
    dx, dy = st["offset"]
    for g in st["geometry"] or [item]:
        pts = [[x + dx, y + dy] for x, y in _prefix(g["points"], st["draw"])]
        if len(pts) >= 2:
            yield g, pts, bool(g.get("closed")) and st["draw"] >= 1


def _text_size(item, st):
    size = item.get("size", 32 if item["kind"] == "tex" else 18) * st["scale"]
    return size * (st["draw"] if item.get("reveal") == "scale" else 1)


def _place_tikz_labels(frame, height):
    """Adjust only local frame offsets. A guide may follow the label in paint order."""
    from .geometry import _place

    if not any(item.get("prefer") for item, _ in frame):
        return
    ink, fixed, labels, states = [], [], [], []
    for item, st in frame:
        if item["kind"] == "path":
            radius = item.get("width", 3) / 2
            if radius:
                for _, pts, closed in _strokes(item, st):
                    ink.extend(
                        dict(a=a, b=b, radius=radius)
                        for a, b in zip(pts, pts[1:] + (pts[:1] if closed else []))
                    )
            continue
        x, y = (a + d for a, d in zip(item["at"], st["offset"]))
        if item["kind"] == "dot":
            ink.append(dict(a=[x, y], b=[x, y], radius=item.get("radius", 6) * st["draw"]))
            continue
        size, value = _text_size(item, st), st["value"]
        # Estimate macro glyphs, not the length of their control words.
        math_label = item["kind"] == "tex"
        if math_label:
            value = re.sub(r"\\[a-zA-Z]+", "x", value).replace("{", "").replace("}", "")
        w = size * max(1, len(value) * (0.7 if math_label else 0.58))
        h = size * (2.4 if math_label and "frac" in st["value"] else 1.3)
        x += w * {"left": 0.5, "right": -0.5}.get(item.get("align"), 0)
        if item.get("prefer"):
            labels.append(
                ([x, y], w, h, item.get("normal", [0, -1]), item.get("gap", 9), item["prefer"] == "avoid")
            )
            states.append(st)
        else:
            fixed.append((x - w / 2, y - h / 2, w, h))
    for st, label, (x, y, w, h) in zip(states, labels, _place(labels, ink, fixed, 960, height)):
        st["offset"][0] += x + w / 2 - label[0][0]
        st["offset"][1] += y + h / 2 - label[0][1]


class _Picture:
    def __init__(self, theme: str):
        self.theme = theme
        self.colors: Dict[str, str] = {}
        self.lines: List[str] = []

    def paint(self, color: Any) -> str:
        if isinstance(color, dict):
            color = color["dark" if self.theme == "obsidian-cinema" else "light"]
        hexa = color if isinstance(color, str) and color.startswith("#") else THEMES[self.theme][color or "ink"]
        name = "ly" + hexa[1:].upper()
        self.colors[name] = hexa[1:].upper()
        return name

    def path(self, item: Mapping[str, Any], st: Mapping[str, Any]) -> None:
        for g, pts, closed in _strokes(item, st):
            opts = [self.paint(item.get("color", "ink")), f"line width={_r(item.get('width', 3) * 0.75)}bp"]
            if st["alpha"] < 1:
                opts.append(f"opacity={_r(st['alpha'])}")
            if item.get("dash"):
                nums = item["dash"].replace(",", " ").split()
                opts.append("dash pattern=" + " ".join(f"{'on' if i % 2 == 0 else 'off'} {_r(float(n) * 0.75)}bp" for i, n in enumerate(nums)))
            arrow = item.get("arrow")
            if arrow and not closed:
                opts.append("{Stealth}-{Stealth}" if arrow == "both" else "-{Stealth}")
            cmd = "\\draw"
            if item.get("fill") is not None and closed:
                cmd = "\\fill" if item.get("width") == 0 else "\\filldraw"
                opts.append("fill=" + self.paint(item["fill"]))
                opts.append(f"fill opacity={_r(item.get('fillOpacity', 1) * st['alpha'])}")
            cubics = g.get("cubics") if st["draw"] >= 1 and not st["offset"][0] and not st["offset"][1] else None
            if cubics:
                body = _coord(cubics[0][0]) + "".join(
                    f"\n    .. controls {_coord(c[1])} and {_coord(c[2])} .. {_coord(c[3])}" for c in cubics
                )
            else:
                body = ""
                for i, p in enumerate(pts):
                    body += ("" if i == 0 else (" -- " if i % 5 else "\n    -- ")) + _coord(p)
            if closed:
                body += " -- cycle"
            self.lines.append(f"  {cmd}[{', '.join(opts)}] {body};")

    def dot(self, item, st):
        if st["draw"] <= 0:
            return
        x, y = item["at"]
        dx, dy = st["offset"]
        r = item.get("radius", 6) * (st["draw"] if st["draw"] < 1 else 1)
        opts = [self.paint(item.get("color", "ink"))]
        if st["alpha"] < 1:
            opts.append(f"opacity={_r(st['alpha'])}")
        self.lines.append(f"  \\fill[{', '.join(opts)}] {_coord([x + dx, y + dy])} circle ({_r(r)});")

    def text(self, item, st):
        if st["draw"] <= 0:
            return
        pt = _text_size(item, st) * 0.75
        anchor = {"left": "west", "right": "east"}.get(item.get("align", "center"), "center")
        x, y = item["at"]
        dx, dy = st["offset"]
        value = st["value"]
        body = f"$\\displaystyle {_math(value)}$" if item["kind"] == "tex" else latex_text(" ".join(value.split("\n")))
        if item.get("family") == "mono" and item["kind"]=="text":
            body = "\\texttt{" + body.replace("\u200b","") + "}"
        opts = [
            f"anchor={anchor}",
            "text=" + self.paint(item.get("color", "ink")),
            f"font=\\fontsize{{{_r(pt)}}}{{{_r(pt * 1.2)}}}\\selectfont",
        ]
        if st["alpha"] < 1:
            opts.append(f"opacity={_r(st['alpha'])}")
        self.lines.append(f"  \\node[{', '.join(opts)}] at {_coord([x + dx, y + dy])} {{{body}}};")


def _redraw_frame(item: Mapping[str, Any], t: float, params=None) -> Sequence[Mapping[str, Any]]:
    frames = item["frames"]
    k = _clamp(_progress(t, item["timing"]))
    a, b = item["range"]
    manual = a != b and params and item.get("slider") in params
    if manual:
        k = _clamp((params[item["slider"]] - a) / (b - a))
    if item.get("discrete"):
        if manual:
            return frames[math.floor(k * (len(frames) - 1) + 0.5)]
        return frames[min(len(frames) - 1, math.floor(k * len(frames) + 1e-10))]
    index = (len(frames) - 1) * k
    i = int(math.floor(index))
    f = index - i
    left = frames[i]
    right = frames[i + 1] if i + 1 < len(frames) else None
    if not right or not f or len(left) != len(right):
        return left
    out = []
    for p, q in zip(left, right):
        if "at" in p and "at" in q:
            out.append({**p, "at": [p["at"][0] + (q["at"][0] - p["at"][0]) * f, p["at"][1] + (q["at"][1] - p["at"][1]) * f]})
        elif p["kind"] == "path" and q["kind"] == "path" and len(p["points"]) == len(q["points"]):
            pts = [[a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f] for a, b in zip(p["points"], q["points"])]
            out.append({**p, "points": pts, "cubics": None})
        else:
            out.append(p)
    return out


def _loupe(lens, t, items, points=None):
    """Project only the drawn geometry. Keep disconnected runs separate."""
    if not lens or t < lens["start"]:
        return []
    from .geometry import _mix, _sub, _add, _scale, _dot, _perp, _cross, _dist, arc_points

    center, z, at, r = lens["center"], lens["zoom"], lens["at"], lens["radius"]
    for pose in lens.get("track", []):
        if pose["start"] <= t:
            k = _progress(t, pose)
            center = _mix(center, pose["center"], k)
            z += (pose["zoom"] - z) * k
    rim = arc_points(at, r, steps=151)
    parts = []

    def project(p):
        return _add(at, _scale(_sub(p, center), z))

    def path(coords, **opts):
        parts.append(dict(kind="path", points=coords, **opts))

    def fill(coords, paint, opacity, fill_opacity):
        v = list(map(project, coords))
        if any(_dist(p, at) > r for p in v):
            for a, b in zip(rim, rim[1:]):
                if not v:
                    break
                d, p, out = _sub(b, a), v[-1], []
                before = _cross(d, _sub(p, a))
                for q in v:
                    after = _cross(d, _sub(q, a))
                    if (before < 0) != (after < 0):
                        out.append(_mix(p, q, before / (before - after)))
                    if after >= 0:
                        out.append(q)
                    p, before = q, after
                v = out
        if len(v) >= 3:
            path(v, closed=True, width=0, fill=paint, opacity=opacity, fillOpacity=fill_opacity)

    distance = _dist(at, center)
    if distance > r + r / z:
        u = _scale(_sub(at, center), 1 / distance)
        path([_add(center, _scale(u, r / z)), _sub(at, _scale(u, r))], color="muted", dash="4 5")
    path(rim, closed=True, width=0, fill="paper")
    for item in items:
        st = _state(item, t)
        draw, opacity, offset = st["draw"], st["alpha"], st["offset"]
        if draw <= 0 or opacity <= 0:
            continue
        color = item.get("color", "ink")
        if item["kind"] == "dot":
            pos = _add(item["at"], offset)
            if not item.get("constrained"):
                pos = (points or {}).get(item.get("id"), pos)
            radius = item.get("radius", 5) * draw
            d = _dist(pos, center)
            if d + radius <= r / z:
                parts.append(
                    dict(kind="dot", at=project(pos), color=color, opacity=opacity, radius=radius * z)
                )
            elif d - radius < r / z:
                fill(arc_points(pos, radius, steps=151), color, opacity, 1)
        elif item["kind"] == "path":
            for g in st["geometry"] or [item]:
                v = [_add(p, offset) for p in _prefix(g["points"], draw)]
                if g.get("closed") and draw >= 1:
                    if item.get("fill"):
                        fill(v, item["fill"], opacity, item.get("fillOpacity", 1))
                    v += v[:1]
                w = item.get("width", 2.5) * z
                if not 0 < w < 2 * r:
                    continue
                run = []
                opts = dict(color=color, width=w, opacity=opacity)
                if item.get("dash"):
                    opts["dash"] = item["dash"]
                for a, b in zip(v, v[1:]):
                    length = _dist(b, a)
                    if not length:
                        continue
                    u = _scale(_sub(b, a), 1 / length)
                    k = _sub(center, a)
                    m = _dot(k, u)
                    h2 = ((r - w / 2) / z) ** 2 - _dot(k, _perp(u)) ** 2
                    h = math.sqrt(max(0, h2))
                    start, end = max(0, m - h), min(length, m + h)
                    if end > start:
                        if not run:
                            run.append(project(_add(a, _scale(u, start))))
                        run.append(project(_add(a, _scale(u, end))))
                    if end <= start or end < length:
                        if len(run) > 1:
                            path(run, **opts)
                        run = []
                if len(run) > 1:
                    path(run, **opts)
    path(arc_points(center, r / z, steps=151), closed=True, color="cyan")
    path(rim, closed=True, color="cyan")
    return parts


def to_tikz(
    tape: Mapping[str, Any],
    time: Optional[float] = None,
    *,
    theme: Optional[str] = None,
    background: bool = True,
    cli=None,
) -> str:
    """A standalone LaTeX document for the frame at ``time`` (default: the end)."""
    tape = validate_tape(dict(tape))
    t = tape["duration"] if time is None else time
    if not (type(t) in (int, float) and 0 <= t <= tape["duration"]):
        raise ValueError("Time outside scene")
    theme = theme or tape.get("theme", "obsidian-cinema")
    if theme not in THEMES:
        raise ValueError("Unknown theme")
    if cli is not None:
        from ._engine import run_cli

        args = ["to-tikz", "-", "--portable", "--time", str(t), "--theme", theme]
        if not background:
            args.append("--transparent")
        return run_cli(cli, tape, args)
    block = [b for b in tape["blocks"] if b["start"] <= t][-1]
    pic = _Picture(theme)
    if background:
        pic.lines.append(
            f"  \\fill[{pic.paint('paper')}] (0,0) rectangle ({960},{_r(block['height'])});"
        )

    geometry = []

    def expand(item: Mapping[str, Any]) -> None:
        kind = item["kind"]
        if kind == "redraw":
            parts = _redraw_frame(item, t)
        elif kind == "model":
            if item["model"]["type"] not in ("olympiad", "inequality", "lattice", "locus"):
                pic.lines.append(f"  % model '{item['model']['type']}' is expanded by the browser exporter only")
                return
            from .models import constructive_frame

            parts = constructive_frame(item["model"], t)
        elif kind in ("legacy", "field", "arrow"):
            pic.lines.append(f"  % {kind} item is exported by the browser exporter only")
            return
        else:
            geometry.append(item)
            return
        for p in parts:
            expand({**p, "effects": [*item.get("effects", []), *p.get("effects", [])]})

    for item in block["items"]:
        expand(item)
    geometry.extend(_loupe(block.get("loupe"), t, geometry))
    frame = []
    for item in geometry:
        st = _state(item, t)
        if st["alpha"] > 0 and st["draw"] > 0:
            frame.append((item, st))
    _place_tikz_labels(frame, block["height"])
    for item, st in frame:
        if item["kind"] == "path":
            pic.path(item, st)
        elif item["kind"] == "dot":
            pic.dot(item, st)
        else:
            pic.text(_focus(item, pic.theme, t), st)
    title = latex_text(" ".join(tape["title"].split()))  # one line: stays inside the % comment
    return "\n".join(
        [
            "\\documentclass[tikz,border=8pt]{standalone}",
            "\\usepackage[T1]{fontenc}",
            "\\usepackage{lmodern,amsmath,amssymb,cancel}",
            "\\usetikzlibrary{arrows.meta}",
            "\\begin{document}",
            f"% {title}: Lyranim frame at {_r(t)} s from Python. Coordinates are CSS pixels, measured from the top left.",
            *[f"\\definecolor{{{n}}}{{HTML}}{{{h}}}" for n, h in pic.colors.items()],
            "\\begin{tikzpicture}[x=.75bp, y=-.75bp, line cap=round, line join=round, every node/.style={inner sep=0pt,outer sep=0pt}]",
            f"  \\useasboundingbox (0,0) rectangle (960,{_r(block['height'])});",
            *pic.lines,
            "\\end{tikzpicture}",
            "\\end{document}",
            "",
        ]
    )


def _loader(script: Union[str, Path]) -> str:
    if isinstance(script, Path):
        code = re.sub(r"</script", r"<\\/script", script.read_text(encoding="utf-8"), flags=re.I)
        return f"<script>{code}</script>"
    url = urlsplit(script)
    if url.scheme != "https" or not url.netloc:
        raise ValueError("Expected an HTTPS renderer or a local Path")
    return f'<script src="{escape(script, quote=True)}"></script>'


def _payload(tape: Mapping[str, Any]) -> str:
    data = json.dumps(tape, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
    return data.replace("&", "\\u0026").replace("<", "\\u003c").replace(">", "\\u003e")


def _player(tape: Mapping[str, Any], mode: str, time: Optional[float], extra: str = "") -> str:
    if mode not in ("cinema", "classroom", "scroll"):
        raise ValueError("Unknown mode")
    end = tape["duration"]
    time = end if time is None else time
    if type(time) not in (int, float) or not 0 <= time <= end:
        raise ValueError("Time outside scene")
    return (
        f'<lyranim-player mode="{mode}" time="{time}"{extra}><script type="application/json">'
        f"{_payload(tape)}</script></lyranim-player>"
    )


def standalone_html(
    tape: Mapping[str, Any],
    *,
    script: Union[str, Path] = AUTOLOAD_URL,
    mode: str = "cinema",
    time: Optional[float] = None,
    lang: str = "en",
) -> str:
    """A complete ``.html`` page that plays the scene.

    With the default hosted autoloader the page needs network access. Pass a
    trusted local ``Path`` to the autoloader to inline it for offline use.
    """
    tape = validate_tape(dict(tape))
    title = escape(tape["title"])
    paper = THEMES[tape.get("theme", "obsidian-cinema")]["paper"]
    return (
        f'<!doctype html>\n<html lang="{escape(lang, quote=True)}">\n<head>\n<meta charset="utf-8">\n'
        '<meta name="viewport" content="width=device-width, initial-scale=1">\n'
        f"<title>{title}</title>\n"
        f"<style>html,body{{margin:0;background:{paper}}}main{{max-width:1100px;margin:0 auto}}</style>\n"
        f"</head>\n<body>\n<main>\n{_player(tape, mode, time)}\n</main>\n{_loader(script)}\n</body>\n</html>\n"
    )


def notebook_iframe(
    tape: Mapping[str, Any],
    *,
    script: Union[str, Path] = AUTOLOAD_URL,
    mode: str = "cinema",
    time: Optional[float] = None,
    height: int = 560,
) -> str:
    """Sandboxed ``<iframe srcdoc>`` for notebook output cells.

    The frame gets ``allow-scripts allow-downloads`` only: no same-origin
    access, so the player cannot read the notebook or its cookies.
    """
    if type(height) is not int or not 100 <= height <= 4096:
        raise ValueError("Invalid height")
    document = (
        '<!doctype html><meta charset="utf-8"><style>body{margin:0}</style>'
        f"{_player(tape, mode, time)}{_loader(script)}"
    )
    title = escape(tape["title"], quote=True)
    return (
        f'<iframe title="{title}" sandbox="allow-scripts allow-downloads" '
        f'style="display:block;width:100%;border:0" height="{height}" '
        f'srcdoc="{escape(document, quote=True)}"></iframe>'
    )


def typescript_module(tape: Mapping[str, Any], *, source: Optional[str] = None) -> str:
    """A ``.lyranim.ts`` module exporting the tape, checked by ``parseTape`` at import."""
    tape = validate_tape(dict(tape))
    body = json.dumps(tape, ensure_ascii=False, allow_nan=False, indent=2)
    origin = f" from {source}" if source else ""
    header = f"// Generated by lyranim for Python{origin}. Edit freely; parseTape re-validates on import."
    return (
        f"{header.replace(chr(10), ' ')}\n"
        'import { parseTape, type LyranimTapeV1 } from "lyranim"\n\n'
        f"export const tape: LyranimTapeV1 = parseTape({body})\n"
        "export default tape\n"
    )
