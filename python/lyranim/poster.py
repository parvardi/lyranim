"""Browser-free posters, plus an adapter to the installed engine for exact KaTeX and live audits.

The standard-library renderer draws text, common inline math, paths, dots,
redraws and the constructive models. Pass cli="lyranim" for the complete
KaTeX and engine model catalogue. Never execute scene data as code.
"""

from __future__ import annotations

from html import escape
import json
import math
import re
import subprocess
from typing import Any, Mapping, Optional

from . import geometry as g
from .export import _prefix, _progress, _r, _redraw_frame, _state
from .models import constructive_frame
from .validate import THEMES, validate_tape, _num, _point

__all__ = ["render_poster_svg", "renderPosterSvg", "audit"]


def _engine(cli, tape, args):
    command = [cli] if isinstance(cli, str) else list(cli)
    result = subprocess.run(
        [*command, *args],
        input=json.dumps(tape, allow_nan=False),
        encoding="utf-8",
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        timeout=600,
    )
    if result.returncode and not (args[0] == "audit" and result.returncode == 1 and result.stdout):
        raise ValueError(result.stderr or "Lyranim CLI failed")
    return result.stdout


def audit(tape, *, both_themes=False, fps=None, all_sliders=False, cli="lyranim"):
    """Measure all visual and temporal gates via the installed CLI and Chromium."""
    args = ["audit", "-"]
    if both_themes:
        args.append("--both-themes")
    if fps is not None:
        args.extend(["--fps", str(fps)])
    if all_sliders:
        args.append("--all-sliders")
    return json.loads(_engine(cli, validate_tape(tape), args))


_SYMBOLS = {
    "le": "≤",
    "leq": "≤",
    "ge": "≥",
    "geq": "≥",
    "ne": "≠",
    "neq": "≠",
    "in": "∈",
    "mid": "∣",
    "varnothing": "∅",
    "cap": "∩",
    "cdot": "·",
    "times": "×",
    "to": "→",
    "iff": "⇔",
    "implies": "⇒",
    "pi": "π",
    "alpha": "α",
    "beta": "β",
    "gamma": "γ",
    "theta": "θ",
    "Delta": "Δ",
    "delta": "δ",
    "infty": "∞",
    "approx": "≈",
    "pm": "±",
    "equiv": "≡",
    "gcd": "gcd",
    "sin": "sin",
    "cos": "cos",
    "forall": "∀",
    "exists": "∃",
    "quad": "  ",
    "qquad": "    ",
    "vdash": "⊢",
    "checkmark": "✓",
    "triangle": "△",
    "angle": "∠",
    "parallel": "∥",
    "perp": "⊥",
    "left": "",
    "right": "",
}


def _inline(value):
    """Native SVG spans for inline arithmetic. Reject unknown notation rather than losing it."""
    value = re.sub(r"\\htmlId\{[\w-]+\}", "", value)
    value = re.sub(r"\\mathbb\{?([RCNZQ])\}?", lambda m: dict(zip("RCNZQ", "ℝℂℕℤℚ"))[m[1]], value)
    value = re.sub(r"\\(?:text|mathrm|mathbf|operatorname)\{([^{}]*)\}", r"\1", value)
    value = re.sub(r"\\(?:[dt]?frac)\{([^{}]+)\}\{([^{}]+)\}", r"(\1)/(\2)", value)
    value = re.sub(r"\\sqrt\{([^{}]+)\}", r"√(\1)", value)
    value = re.sub(r"\\[ ,;:]", " ", value)

    def symbol(match):
        if match[1] not in _SYMBOLS:
            raise ValueError("Use cli='lyranim' for KaTeX command " + match[0])
        return _SYMBOLS[match[1]]

    value = re.sub(r"\\([a-zA-Z]+)", symbol, value)
    chunks = re.split(r"([_^](?:\{[^{}]*\}|.))", value)
    parts, length = [], 0.0
    for i, chunk in enumerate(chunks):
        raw = (chunk[1:] if i % 2 else chunk).replace("{", "").replace("}", "")
        body = escape(raw, quote=False)
        length += len(raw) * (0.68 if i % 2 else 1)
        if i % 2:
            shift = "super" if chunk[0] == "^" else "sub"
            body = f'<tspan baseline-shift="{shift}" font-size="68%">{body}</tspan>'
        parts.append(body)
    return "".join(parts), length, 1.7 if len(chunks) > 1 else 1.2


def _lum(c):
    v = 0.0
    for i, w in zip((1, 3, 5), (0.2126, 0.7152, 0.0722)):
        x = int(c[i : i + 2], 16) / 255
        v += w * (x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4)
    return v + 0.05


def _items(block, t, state):
    for p in block["items"]:
        if any(e["kind"] in ("morph", "cancel") for e in p.get("effects", [])):
            raise ValueError("Use cli='lyranim' for path morphs or cancellations")
        kind = p["kind"]
        if kind == "model":
            values = constructive_frame(p["model"], t, **state)
        elif kind == "redraw":
            values = _redraw_frame(p, t, state["params"])
        elif kind in ("field", "legacy", "arrow") or p.get("dock") or p.get("arrow"):
            raise ValueError("Use cli='lyranim' for fields, legacy content or arrows")
        else:
            yield p
            continue
        for q in values:
            yield {**q, "effects": [*p.get("effects", []), *q.get("effects", [])]}


def _frame(block, t, theme, state):
    palette = THEMES[theme]
    paper = _lum(palette["paper"])

    def paint(color):
        if isinstance(color, dict):
            color = color["dark" if theme == "obsidian-cinema" else "light"]
        return palette.get(color, color)

    def weight(color, alpha):
        y = _lum(color)
        return min(1, (max(paper, y) / min(paper, y) - 1) * alpha / 4)

    center, zoom = [480, block["height"] / 2], min(1, 540 / block["height"])
    for f in block.get("focus", []):
        if t >= f["start"]:
            k = _progress(t, f)
            center = g._mix(center, f["center"], k)
            zoom += (f["zoom"] - zoom) * k
    shift = g._sub([480, 270], g._scale(center, zoom))

    def outside(box):
        x, y, w, h = box
        return (
            x < 0
            or y < 0
            or x + w > 960
            or y + h > block["height"]
            or x * zoom + shift[0] < 0
            or y * zoom + shift[1] < 0
            or (x + w) * zoom + shift[0] > 960
            or (y + h) * zoom + shift[1] > 540
        )

    body, ink, labels, fixed, auto = [], [], [], [], []
    score, issues = 0.0, 0
    for item in _items(block, t, state):
        kind, st = item["kind"], _state(item, t)
        if item.get("fixedInFrame") and block.get("focus"):

            def project(p):
                return g._scale(g._sub(p, shift), 1 / zoom)

            st["offset"] = g._scale(st["offset"], 1 / zoom)
            if kind == "path":
                item = {**item, "points": [project(p) for p in item["points"]], "width": item.get("width", 2.5) / zoom}
            else:
                item = {**item, "at": project(item["at"])}
                st["scale"] /= zoom
        alpha, draw = st["alpha"], st["draw"]
        if alpha <= 0 or draw <= 0:
            continue
        color = paint(item.get("color", "ink"))
        effects = item.get("effects", [])
        pulse = 0.0
        for e in effects:
            if e["kind"] == "indicate" and e["start"] <= t <= e["start"] + e["duration"]:
                pulse = math.sin(math.pi * _progress(t, e))
        if kind == "path":
            for shape in st["geometry"] or [item]:
                pts = [g._add(p, st["offset"]) for p in _prefix(shape["points"], draw)]
                if len(pts) < 2:
                    continue
                w = item.get("width", 2.5) * (1 + 0.6 * pulse)
                closed = shape.get("closed") and draw >= 1
                d = "M" + "L".join(f"{_r(x)} {_r(y)}" for x, y in pts) + ("Z" if closed else "")
                fill = paint(item.get("fill", "none")) if draw >= 1 else "none"
                opacity = item.get("fillOpacity", 1)
                dash = f' stroke-dasharray="{escape(item["dash"])}"' if item.get("dash") else ""
                body.append(
                    f'<path d="{d}" stroke="{color}" stroke-width="{w}" fill="{fill}" '
                    f'opacity="{alpha}" fill-opacity="{opacity}"{dash}/>'
                )
                length = 0.0
                for a, b in zip(pts, pts[1:] + (pts[:1] if closed else [])):
                    if w:
                        ink.append(dict(a=a, b=b, radius=w / 2))
                    length += g._dist(a, b)
                issues += any(outside((x - w / 2, y - w / 2, w, w)) for x, y in pts)
                score += min(3, length / 120) * (
                    weight(color, alpha) if w else weight(fill, alpha * opacity) if fill != "none" else 0
                )
            continue
        at = g._add(item["at"], st["offset"])
        if kind == "dot":
            if not item.get("constrained"):
                at = state["points"].get(item.get("id"), at)
            x, y = at
            radius = item.get("radius", 5) * (1 + 0.45 * pulse) * draw
            ink.append(dict(a=at, b=at, radius=radius))
            body.append(f'<circle cx="{_r(x)}" cy="{_r(y)}" r="{_r(radius)}" fill="{color}" opacity="{alpha}"/>')
            issues += outside((x - radius, y - radius, radius * 2, radius * 2))
            score += min(1, radius / 5) * weight(color, alpha)
            continue
        math_label = kind == "tex"
        size = item.get("size", 32 if math_label else 18) * st["scale"] * (1 + 0.09 * pulse)
        if item.get("reveal") == "scale":
            size *= draw
            draw = 1
        value = st["value"]
        if math_label:
            svg, n, height = _inline(value)
        else:
            svg, n, height = escape(value, quote=False), len(value), 1.2
        w, h = size * 0.57 * n, size * height
        x = at[0] - w * {"left": 0, "right": 1}.get(item.get("align"), 0.5)
        box = (x, at[1] - h / 2, w, h)
        if item.get("prefer"):
            auto.append(
                ([x + w / 2, at[1]], w, h, item.get("normal", [0, -1]), item.get("gap", 9), item["prefer"] == "avoid")
            )
            box = None
        else:
            fixed.append(box)
        family = (
            "serif" if math_label else {"mono": "monospace", "serif": "serif"}.get(item.get("family"), "sans-serif")
        )
        start, end = "", ""
        if draw < 1:
            start = (
                f'<svg width="{_r(w * draw)}" y="{_r(-h / 2)}" height="{_r(h)}" overflow="hidden">'
                f'<g transform="translate(0 {_r(h / 2)})">'
            )
            end = "</g></svg>"
        labels.append(
            (
                box,
                start + f'<text y="{_r(size * 0.33)}" fill="{color}" opacity="{alpha}" font-family="{family}" '
                f'font-size="{_r(size)}" font-weight="{item.get("weight", 400)}" '
                f'textLength="{_r(w)}" lengthAdjust="spacingAndGlyphs">{svg}</text>' + end,
            )
        )
        if draw < 1 or any(e["kind"] == "match" and e["start"] < t < e["start"] + e["duration"] for e in effects):
            issues += 1
        score += (3 if math_label else 1) * min(2, (w + h) / 90) * weight(color, alpha) * draw

    placed = iter(g._place(auto, ink, fixed, 960, block["height"]))
    boxes = []
    for box, contents in labels:
        b = box or next(placed)
        x, y, _, h = b
        issues += outside(b) + any(g._hits(b, seg) for seg in ink) + sum(g._overlap(b, q) for q in boxes)
        boxes.append(b)
        body.append(f'<g transform="translate({_r(x)} {_r(y + h / 2)})">{contents}</g>')
    svg = (
        f'<g transform="translate({_r(shift[0])} {_r(shift[1])}) scale({zoom})" '
        f'stroke-linecap="round" stroke-linejoin="round">{"".join(body)}</g>'
    )
    return score, issues, svg


def render_poster_svg(
    tape: Mapping[str, Any], options: Optional[Mapping[str, Any]] = None, *, cli=None, **kwargs: Any
) -> str:
    """Pick a representative SVG in either theme. Explicit time is in seconds.

    Pass cli="lyranim" to use the exact TypeScript renderer for all models,
    macros, arrows and advanced TeX, without Playwright.
    """
    tape = validate_tape(dict(tape))
    opts = {k: v for k, v in {**(options or {}), **kwargs}.items() if v is not None}
    if cli is not None:
        return _engine(cli, tape, ["poster", "-", "--options", json.dumps(opts, allow_nan=False)])
    theme = opts.get("theme", tape.get("theme", "obsidian-cinema"))
    samples, time = opts.get("samples", 20), opts.get("time")
    if theme not in THEMES or type(samples) is not int or not 1 <= samples <= 120:
        raise ValueError("Invalid poster settings")
    if time is not None and not (type(time) in (float, int) and 0 <= time <= tape["duration"]):
        raise ValueError("Invalid poster time")
    if tape.get("strokes") or opts.get("notes"):
        raise ValueError("Use cli='lyranim' for block ink")
    state = {k: opts.get("state", {}).get(k, {}) for k in ("params", "points")}
    if (
        not all(isinstance(v, Mapping) for v in state.values())
        or not all(map(_num, state["params"].values()))
        or not all(map(_point, state["points"].values()))
    ):
        raise ValueError("Invalid poster state")
    times = [time] if time is not None else [tape["duration"] * (i / samples) for i in range(samples + 1)]
    best, poster = -math.inf, ""
    for t in times:
        block = next((b for b in reversed(tape["blocks"]) if b["start"] <= t), tape["blocks"][0])
        score, issues, body = _frame(block, t, theme, state)
        if t >= tape["duration"] * 0.15:
            score *= 1.04
        rank = 1 - 1 / (1 + score) - issues if score else -math.inf
        if rank >= best:
            best = rank
            stamp = int(t) if t == int(t) else t
            poster = (
                f'<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540" '
                f'data-time="{stamp}" data-issues="{issues}"><title>{escape(tape["title"])}</title>'
                f'<rect width="960" height="540" fill="{THEMES[theme]["paper"]}"/>{body}</svg>'
            )
    return re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", poster)


renderPosterSvg = render_poster_svg
