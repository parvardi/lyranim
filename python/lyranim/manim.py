"""Translate Manim Community scenes into Lyranim scenes, with diagnostics.

>>> from lyranim.manim import translate
>>> result = translate(Path("scene.py"), scene="Intro")
>>> print(result.report())          # file:line:col: severity code: message
>>> result.scene                     # a lyranim.Scene (None if nothing translated)

``translate`` is lenient: it skips statements it cannot translate and reports
each one with its line, column, a stable code and a hint. ``strict=True``
raises ``ValueError`` listing every error instead. The source is parsed with
:mod:`ast` and interpreted by a bounded reader; it is never imported or run.
"""

from __future__ import annotations

from copy import deepcopy
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Optional, Union as Either

from ._manim import MAX_BYTES, _bars, _boolean, _brace, _code, _decimal, format_diagnostic
from ._manim import translate as _translate
from .export import _state
from .scene import Scene, _ease, _number, _point, _positive

__all__ = ["Translation", "translate", "format_diagnostic"]


@dataclass
class Translation:
    """The outcome of a translation. ``scene`` is ``None`` only on total failure."""

    scene: Optional[Scene]
    diagnostics: List[Dict[str, Any]] = field(default_factory=list)
    scene_name: Optional[str] = None
    filename: str = "<manim>"

    @property
    def errors(self) -> List[Dict[str, Any]]:
        return [d for d in self.diagnostics if d["severity"] == "error"]

    @property
    def warnings(self) -> List[Dict[str, Any]]:
        return [d for d in self.diagnostics if d["severity"] == "warning"]

    @property
    def ok(self) -> bool:
        """True when nothing was skipped (warnings and notes may remain)."""
        return self.scene is not None and not self.errors

    def report(self, *, include_info: bool = True) -> str:
        shown = [d for d in self.diagnostics if include_info or d["severity"] != "info"]
        if not shown:
            return f"{self.filename}: translated {self.scene_name} with no diagnostics"
        return "\n".join(format_diagnostic(d, self.filename) for d in shown)


def translate(
    source: Either[str, Path], scene: Optional[str] = None, *, strict: bool = False, filename: Optional[str] = None
) -> Translation:
    """Translate literal ManimCE source text or an explicit ``Path``."""
    if isinstance(source, Path):
        if source.stat().st_size > MAX_BYTES:
            raise ValueError("Scene over 200 KB")
        filename = filename or str(source)
        source = source.read_text(encoding="utf-8")
    result = _translate(source, scene)
    out = Translation(
        scene=Scene.from_tape(result.tape) if result.tape is not None else None,
        diagnostics=list(result.diagnostics),
        scene_name=result["scene"],
        filename=filename or "<manim>",
    )
    if strict and (out.errors or out.scene is None):
        raise ValueError(
            f"Unsupported ManimCE input ({len(out.errors)} error(s)):\n" + out.report(include_info=False)
        )
    return out


__all__ += [
    "MovingCameraScene",
    "ZoomedScene",
    "LinearTransformationScene",
    "ValueTracker",
    "DecimalNumber",
    "always_redraw",
    "add_updater",
    "Union",
    "Intersection",
    "Difference",
    "Exclusion",
    "BraceBetweenPoints",
    "BarChart",
    "Code",
]


class MovingCameraScene(Scene):
    """A seekable full-stage camera. Coordinates are logical CSS pixels."""

    def add(self, *items, advance=True):
        flat = [deepcopy(p) for group in items for p in ([group] if isinstance(group, dict) else group)]
        if self.time:
            for p in flat:
                p.setdefault("effects", []).insert(0, dict(kind="create", start=self.time, duration=0))
        return super().add(flat, advance=advance)

    def play(self, *tracks):
        """Play sampled redraw items starting at the current time."""
        items = deepcopy(tracks)
        for p in items:
            p["timing"]["start"] += self.time
        return self.add(*items)

    def save_state(self):
        block = self._data["blocks"][-1]
        default = dict(center=[480, block["height"] / 2], zoom=min(1, 540 / block["height"]))
        block_id = block["id"]
        self._camera = block_id, deepcopy(block.get("focus", [default])[-1])
        return self

    def restore(self, duration=1):
        if not hasattr(self, "_camera") or self._camera[0] != self._data["blocks"][-1]["id"]:
            raise ValueError("Save camera first")
        pose = self._camera[1]
        return self.focus(pose["center"], pose["zoom"], duration=duration)


class ZoomedScene(MovingCameraScene):
    """A second camera whose circular inset magnifies the drawn geometry."""

    def activate_zooming(self, *, at=(790, 150), radius=112, center=(480, 270), zoom=3):
        b = self._data["blocks"][-1]
        if "loupe" in b or radius > 480:
            raise ValueError("Invalid loupe")
        b["loupe"] = dict(
            start=self.time, at=_point(at), radius=_positive(radius), center=_point(center), zoom=_positive(zoom)
        )
        return self

    def zoom_to(self, center, zoom, duration=1):
        lens = self._data["blocks"][-1].get("loupe")
        if not lens or duration < 0:
            raise ValueError("Expected an active loupe and a nonnegative duration")
        cue = dict(start=self.time, center=_point(center), zoom=_positive(zoom), duration=_number(duration))
        lens.setdefault("track", []).append(cue)
        return self.wait(duration)


class LinearTransformationScene(MovingCameraScene):
    """Animate y-up 2×2 maps about the current block's centre."""

    def apply_matrix(self, matrix, duration=1):
        (a, b), (c, d) = map(_point, matrix)
        if _number(duration) < 0:
            raise ValueError("Negative duration")
        cy = self._data["blocks"][-1]["height"] / 2
        for item in self._items:
            if item.get("fixedInFrame") or item["kind"] not in ("path", "text", "tex", "dot"):
                continue
            st = _state(item, self.time)
            if not st["alpha"]:
                continue
            dx, dy = st["offset"]

            def transform(p):
                x, y = p[0] + dx - 480, p[1] + dy - cy
                return [480 + (a * x - b * y), cy + (d * y - c * x)]

            effect = dict(start=self.time, duration=duration)
            if item["kind"] == "path":
                parts = st["geometry"] or [item]
                if len(parts) != 1:
                    raise ValueError("Incompatible linear map")
                points = [transform(p) for p in parts[0]["points"]]
                to = dict(points=[[x - dx, y - dy] for x, y in points])
                if "closed" in parts[0]:
                    to["closed"] = parts[0]["closed"]
                effect.update(kind="morph", pointwise=True, to=[to])
            else:
                effect.update(kind="move", to=transform(item["at"]))
            item.setdefault("effects", []).append(effect)
        return self.wait(duration)


class ValueTracker:
    """A scalar used only during authoring."""

    def __init__(self, value, name=None):
        self.value = _number(value)
        self.name = name

    def get_value(self):
        return self.value

    def set_value(self, value):
        self.value = _number(value)
        return self

    def increment_value(self, delta):
        return self.set_value(self.value + _number(delta))


def DecimalNumber(value, *, places=2, at=(480, 270), size=28, color="ink"):
    """A selectable, fixed-precision decimal with JS-compatible rounding."""
    return dict(
        kind="tex", value=_decimal(_number(value), places), at=_point(at), size=_positive(size), color=color
    )


def always_redraw(tracker, to, draw, *, steps=30, duration=2, ease=None):
    """Sample an author-provided Python callable. No callable enters the tape."""
    if type(steps) is not int or not 1 <= steps <= 10000 or _number(duration) < 0:
        raise ValueError("Invalid sampling interval")
    start, end = tracker.get_value(), _number(to)
    timing = dict(start=0, duration=duration)
    if ease is not None:
        timing["ease"] = _ease(ease)
    frames = []
    try:
        for i in range(steps + 1):
            tracker.set_value(start + (end - start) * (i / steps))
            value = draw(tracker.get_value())
            frames.append(deepcopy([value] if isinstance(value, dict) else list(value)))
    except Exception:
        tracker.set_value(start)
        raise
    item = dict(kind="redraw", range=[start, end], frames=frames, timing=timing)
    if tracker.name:
        item["slider"] = tracker.name
    return item


def add_updater(item, tracker, to, update, **options):
    """Update a detached copy at every sample. Mutation never accumulates."""

    def draw(x):
        base = deepcopy(item)
        result = update(base, x)
        return base if result is None else result

    return always_redraw(tracker, to, draw, **options)


def _combine(name, left, right, color=None, width=None, fill=None, fill_opacity=None):
    style = dict(color=color, width=width, fill=fill, fillOpacity=fill_opacity)
    return _boolean(name, left, right, **{k: v for k, v in style.items() if v is not None})


def Union(left, right, **options):
    return _combine("Union", left, right, **options)


def Intersection(left, right, **options):
    return _combine("Intersection", left, right, **options)


def Difference(left, right, **options):
    return _combine("Difference", left, right, **options)


def Exclusion(left, right, **options):
    return _combine("Exclusion", left, right, **options)


BraceBetweenPoints = _brace
BarChart = _bars
Code = _code
