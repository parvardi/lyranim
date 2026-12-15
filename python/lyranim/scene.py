"""Build v1 tapes in seconds and logical CSS pixels. Rendering stays in the browser."""

from __future__ import annotations

from copy import deepcopy
import json
import math
from pathlib import Path
import re
from typing import Any, Callable, Dict, Iterable, List, Mapping, Optional, Sequence, Tuple, Union

from ._manim import convert
from .export import AUTOLOAD_URL, notebook_iframe, standalone_html, to_tikz, typescript_module
from .narration import to_webvtt
from .proof import CalcChainBoard, ProofGoalCard, TheoremStage
from .share import encode_scene, studio_url
from .validate import EASES, THEMES, validate_tape

__all__ = ["Scene", "from_manim"]

_SCRIPT = AUTOLOAD_URL
_THEMES = tuple(THEMES)

Point = Union[Tuple[float, float], List[float]]
Item = Dict[str, Any]


def _number(x):
    if type(x) not in (int, float) or not math.isfinite(x):
        raise ValueError("Expected a finite number")
    return x


def _positive(x):
    if _number(x) <= 0:
        raise ValueError("Expected a positive number")
    return x


def _point(p):
    if not isinstance(p, (list, tuple)) or len(p) != 2:
        raise ValueError("Expected a pair of coordinates")
    return [_number(x) for x in p]


def _label(s):
    if not isinstance(s, str) or not s.strip():
        raise ValueError("Expected non-empty text")
    return s


def _name(s):
    if not re.fullmatch(r"[A-Za-z][a-zA-Z0-9_-]{0,79}", _label(s)):
        raise ValueError("Invalid identifier")
    return s


def _ease(e):
    if e is None:
        return None
    if isinstance(e, (list, tuple)):
        if not 2 <= len(e) <= 64:
            raise ValueError("Bezier easing needs 2 to 64 ordinates")
        return [_number(x) for x in e]
    if e not in EASES:
        raise ValueError(f"Unknown easing {e!r}; use one of {', '.join(EASES)}")
    return e


def _json(data, indent=None):
    return json.dumps(
        data,
        ensure_ascii=False,
        allow_nan=False,
        indent=indent,
        separators=None if indent else (",", ":"),
    )


def _rounded(value, places=3):
    if isinstance(value, float):
        r = round(value, places)
        return int(r) if r.is_integer() else r
    if isinstance(value, list):
        return [_rounded(v, places) for v in value]
    if isinstance(value, tuple):
        return [_rounded(v, places) for v in value]
    if isinstance(value, dict):
        return {k: v if k in ("value", "tex") else _rounded(v, places) for k, v in value.items()}
    return deepcopy(value)


def _effect_end(item: Mapping[str, Any]) -> float:
    ends = [e["start"] + e["duration"] for e in item.get("effects", [])]
    for key in ("timing",):
        if key in item:
            ends.append(item[key]["start"] + item[key]["duration"])
    if item.get("kind") == "model":
        t = item["model"]["timing"]
        ends.append(t["start"] + t["duration"])
    return max(ends, default=0)


class Scene:
    """Chain drawing and timing calls. Use to_dict() for a detached, editable copy.

    Coordinates are logical CSS pixels on a 960-wide screen (540 tall per
    block by default), y down. Times are seconds, angles radians. Each drawing
    call starts at the current time and advances it by its ``duration``.
    """

    def __init__(self, title="Untitled", *, theme="obsidian-cinema", source=None, metadata=None):
        if theme not in _THEMES:
            raise ValueError("Unknown theme")
        self._data = dict(
            version=1,
            title=_label(title),
            theme=theme,
            blocks=[dict(id="main", start=0, height=540, items=[])],
        )
        if source is not None:
            self._data["source"] = _label(source)
        if metadata is not None:
            if not isinstance(metadata, dict):
                raise ValueError("Expected a metadata dictionary")
            self._data["metadata"] = deepcopy(metadata)
        self._time = 0

    @classmethod
    def from_tape(cls, data):
        """Wrap a v1 tape, retaining its metadata. The player validates the full schema."""
        data = json.loads(data) if isinstance(data, str) else deepcopy(data)
        if not isinstance(data, dict) or data.get("version") != 1 or not data.get("blocks"):
            raise ValueError("Expected a v1 tape")
        result = cls(data.get("title"), theme=data.get("theme", _THEMES[0]))
        result._time = _positive(data.pop("duration", None))
        result._data = data
        _json(data)
        return result

    # ------------------------------------------------------------------ clock
    @property
    def time(self):
        return self._time

    @property
    def title(self) -> str:
        return self._data["title"]

    @property
    def _items(self):
        return self._data["blocks"][-1]["items"]

    def block(self, name, title=None, *, height=540):
        """Start a new page at the current time. Item names are block-local."""
        blocks = self._data["blocks"]
        block = dict(id=_name(name), start=self.time, height=_positive(height), items=[])
        if height > 50000:
            raise ValueError("Block too tall")
        if title is not None:
            block["title"] = _label(title)
        if not self.time and len(blocks) == 1 and not self._items:
            blocks[0] = block
        elif any(b["id"] == name for b in blocks):
            raise ValueError("Duplicate block")
        else:
            blocks.append(block)
        return self

    def cue(self, name):
        """Name the current time. Narration and the transcript seek to cues."""
        entry = dict(id=_name(name), time=self.time)
        timeline = self._data.setdefault("timeline", [])
        if any(c["id"] == name for c in timeline):
            raise ValueError("Duplicate cue")
        timeline.append(entry)
        return self

    def wait(self, duration=1):
        if _number(duration) < 0:
            raise ValueError("Negative duration")
        self._time = _number(self.time + duration)
        return self

    def _effect(self, item, kind, duration, ease=None, **values):
        start = self.time
        self.wait(duration)
        effect = dict(kind=kind, start=start, duration=duration, **values)
        if ease is not None:
            effect["ease"] = _ease(ease)
        item.setdefault("effects", []).append(effect)
        return self

    def _claim(self, item, name):
        if name is not None:
            if any(p.get("id") == name for p in self._items):
                raise ValueError("Duplicate item")
            item["id"] = _name(name)

    def _draw(self, item, duration, name, style):
        if style.keys() & {"kind", "effects", "id", "at", "points", "value"}:
            raise ValueError("Reserved style key")
        ease = _ease(style.pop("ease", None))
        self._claim(item, name)
        item.update(deepcopy(style))
        _json(item)
        self._effect(item, "write" if item["kind"] in ("tex", "text") else "create", duration, ease)
        self._items.append(item)
        return self

    # --------------------------------------------------------------- drawing
    def tex(self, value, at=(480, 270), *, name=None, duration=1, size=48, **style):
        """Selectable KaTeX math. Omit dollar signs."""
        return self._draw(
            dict(kind="tex", value=_label(value), at=_point(at), size=_positive(size)), duration, name, style
        )

    def text(self, value, at=(480, 270), *, name=None, duration=1, size=24, **style):
        return self._draw(
            dict(kind="text", value=_label(value), at=_point(at), size=_positive(size)), duration, name, style
        )

    def label(self, value, at, *, name=None, duration=0.4, size=19, **style):
        """Small math label that the layout solver may nudge away from ink."""
        style.setdefault("prefer", "auto")
        return self.tex(value, at, name=name, duration=duration, size=size, **style)

    def dot(self, at, *, name=None, duration=0.35, radius=6, draggable=False, **style):
        """A point. ``draggable=True`` makes a handle (it needs a ``name``)."""
        if draggable and name is None:
            raise ValueError("A draggable dot needs a name")
        return self._draw(
            dict(kind="dot", at=_point(at), radius=_positive(radius), draggable=bool(draggable)),
            duration,
            name,
            style,
        )

    def path(self, points, *, name=None, duration=1, width=3, **style):
        points = [_point(p) for p in points]
        if len(points) < 2:
            raise ValueError("Path needs two or more points")
        if _number(width) < 0 or width > 4096:
            raise ValueError("Stroke width must be 0 to 4096 (0 draws fill only)")
        return self._draw(dict(kind="path", points=points, width=width), duration, name, style)

    def line(self, a, b, **opts):
        return self.path([a, b], **opts)

    def arrow(self, a, b, **opts):
        opts.setdefault("arrow", True)
        return self.path([a, b], **opts)

    def polygon(self, points, **opts):
        opts.setdefault("closed", True)
        return self.path(points, **opts)

    def circle(self, center, radius, *, steps=128, **opts):
        x, y = _point(center)
        _positive(radius)
        if type(steps) is not int or not 3 <= steps <= 10000:
            raise ValueError("Expected 3 to 10000 vertices")
        angles = (math.tau * i / steps for i in range(steps))
        return self.path(
            [(x + radius * math.cos(t), y + radius * math.sin(t)) for t in angles], closed=True, **opts
        )

    def plot(self, fn: Callable[[float], float], x_range, *, axes=None, samples=200, **opts):
        """Sample ``y = fn(x)`` into a path. ``axes`` maps data to pixels.

        Without ``axes`` the data is drawn on a default frame centred on the
        screen at 60 px per unit. Non-finite samples split nothing; they raise.
        """
        from .plot import Axes

        axes = axes or Axes((x_range[0], x_range[1]), (-4.5, 4.5))
        return self.path(axes.graph(fn, x_range, samples=samples), **opts)

    def connect(self, a, b, *, name=None, duration=0.5, arrow=False, pad=0, **style):
        """An edge docked to two named items. It follows them when they are dragged."""
        pa, pb = self._get(a), self._get(b)
        pts = [_point(pa.get("at") or pa["points"][0]), _point(pb.get("at") or pb["points"][0])]
        style.setdefault("width", 2.5)
        return self.path(
            pts, name=name, duration=duration, arrow=arrow, dock=dict(**{"from": a, "to": b}, pad=pad), **style
        )

    def link(self, a, b, *, duration=0.5, **style):
        """A dependency arrow (``kind: "arrow"``) between two named items."""
        self._get(a), self._get(b)
        item = {"kind": "arrow", "from": a, "to": b}
        item.update(deepcopy(style))
        self._effect(item, "create", duration)
        self._items.append(item)
        return self

    def draggable_polygon(self, vertices: Mapping[str, Point], *, color="cyan", closed=True, **style):
        """Named draggable vertices joined by docked edges.

        For a construction whose dependent points recompute while dragging
        (orthocenter, nine-point circle ...), use ``models.triangle``.
        """
        names = list(vertices)
        if len(names) < 2:
            raise ValueError("Expected two or more vertices")
        for n in names:
            self.dot(vertices[n], name=n, draggable=True, color=color, glow=True, radius=7, duration=0.25)
        pairs = list(zip(names, names[1:])) + ([(names[-1], names[0])] if closed and len(names) > 2 else [])
        for a, b in pairs:
            self.connect(a, b, color=color, **style)
        return self

    # -------------------------------------------------------------- effects
    def _get(self, name):
        _name(name)
        for item in self._items:
            if item.get("id") == name:
                return item
        raise ValueError(f"Unknown item in the current block: {name}")

    def match(
        self,
        name,
        value,
        *,
        duration=1,
        path_arc=0,
        trail=False,
        unmatched=None,
        highlight=None,
        substitutions=None,
        ease=None,
    ):
        """TransformMatchingTex: morph shared terms of ``name`` into ``value``."""
        item = self._get(name)
        if item["kind"] != "tex" or abs(_number(path_arc)) >= math.tau:
            raise ValueError("Match needs math and an arc shorter than a turn")
        extra: Dict[str, Any] = {}
        if unmatched is not None:
            if unmatched not in ("fade", "scale"):
                raise ValueError("unmatched is 'fade' or 'scale'")
            extra["unmatched"] = unmatched
        if highlight is not None:
            extra["highlight"] = [_name(h) for h in highlight]
        if substitutions is not None:
            if not isinstance(substitutions, dict) or not all(
                isinstance(k, str) and k and isinstance(v, str) and v for k, v in substitutions.items()
            ):
                raise ValueError("Substitutions map non-empty TeX to non-empty TeX")
            extra["substitutions"] = dict(substitutions)
        return self._effect(
            item, "match", duration, ease, tex=_label(value), pathArc=path_arc, trail=bool(trail), **extra
        )

    def move(self, name, to, *, duration=1, path_arc=0, ease=None, scale=None):
        if abs(_number(path_arc)) >= math.tau:
            raise ValueError("Arc must be shorter than a turn")
        item = self._get(name)
        if scale is not None and item["kind"] not in ("tex", "text"):
            raise ValueError("Move scale is for text and math")
        extra = {} if scale is None else {"scale": _positive(scale)}
        return self._effect(item, "move", duration, ease, to=_point(to), pathArc=path_arc, **extra)

    def along(self, name, route, *, duration=1, ease=None):
        """Carry an item's anchor along a polyline route."""
        pts = [_point(p) for p in route]
        if not pts:
            raise ValueError("Route needs points")
        return self._effect(self._get(name), "along", duration, ease, route=dict(points=pts))

    def morph(self, name, targets, *, duration=1, ease=None):
        """Morph a path into one or more target polylines (changed path counts allowed)."""
        item = self._get(name)
        if item["kind"] != "path":
            raise ValueError("Only paths morph")
        if targets and isinstance(targets[0][0], (int, float)):
            targets = [targets]
        to = []
        for t in targets:
            if isinstance(t, dict):
                g = dict(points=[_point(p) for p in t["points"]])
                if "closed" in t:
                    g["closed"] = bool(t["closed"])
            else:
                g = dict(points=[_point(p) for p in t])
            if not g["points"]:
                raise ValueError("Empty morph target")
            to.append(g)
        if not 0 < len(to) <= 256:
            raise ValueError("Use 1 to 256 morph targets")
        return self._effect(item, "morph", duration, ease, to=to)

    def cancel(self, name, ids, *, duration=0.6):
        """Strike through the TeX terms marked ``\\htmlId{id}{...}``."""
        item = self._get(name)
        if item["kind"] != "tex":
            raise ValueError("Only math cancels")
        return self._effect(item, "cancel", duration, ids=[_name(i) for i in ids])

    def fade(self, name, duration=1):
        return self._effect(self._get(name), "fade", duration)

    def indicate(self, name, duration=1):
        return self._effect(self._get(name), "indicate", duration)

    def focus(self, center, zoom, *, duration=1, ease=None):
        """Animate the block camera to ``center`` at ``zoom`` (1 = unzoomed)."""
        entry = dict(center=_point(center), zoom=_positive(zoom), start=self.time, duration=_number(duration))
        if ease is not None:
            entry["ease"] = _ease(ease)
        self._data["blocks"][-1].setdefault("focus", []).append(entry)
        return self.wait(duration)

    # ------------------------------------------------------ interactivity
    def slider(self, name, min=0, max=1, *, value=None, step=None, label=None, block=None):
        """A live scalar shown under the player. Models and redraws bind to it."""
        _name(name)
        lo, hi = _number(min), _number(max)
        value = lo if value is None else _number(value)
        step = (hi - lo) / 100 if step is None else _positive(step)
        if not (hi > lo and lo <= value <= hi and step > 0):
            raise ValueError("Slider needs min < max, a value inside and a positive step")
        sliders = self._data.setdefault("sliders", [])
        if any(s["name"] == name for s in sliders):
            raise ValueError("Duplicate slider")
        entry = dict(name=name, min=lo, max=hi, step=step, value=value)
        if label is not None:
            entry["label"] = _label(label)
        if block is not None:
            if not any(b["id"] == block for b in self._data["blocks"]):
                raise ValueError("Unknown block")
            entry["blockId"] = block
        sliders.append(entry)
        return self

    def model(
        self,
        spec: Mapping[str, Any],
        *,
        center=(480, 270),
        scale=60,
        duration=4,
        ease=None,
        slider=None,
        range=None,
        name=None,
        **style,
    ):
        """Add a model from :mod:`lyranim.models`. Its timeline starts now.

        ``slider`` binds the model's parameter to a slider by name; ``range``
        maps the parameter's [0, 1] progress (default ``[0, 1]``).
        """
        m = deepcopy(dict(spec))
        if "type" not in m:
            raise ValueError("Expected a model spec from lyranim.models")
        m.update(center=_point(center), scale=_positive(scale), timing=dict(start=self.time, duration=_number(duration)))
        if ease is not None:
            m["timing"]["ease"] = _ease(ease)
        if slider is not None:
            if not any(s["name"] == slider for s in self._data.get("sliders", [])):
                raise ValueError(f"Define slider {slider!r} first")
            m["slider"] = slider
        if range is not None:
            m["range"] = _point(range)
        item = dict(kind="model", model=m)
        self._claim(item, name)
        item.update(deepcopy(style))
        self._checked_append(item)
        return self.wait(duration)

    def redraw(
        self,
        frames: Sequence[Sequence[Item]],
        *,
        duration=2,
        ease=None,
        slider=None,
        range=(0, 1),
        name=None,
    ):
        """Keyframed primitives (``always_redraw``). Adjacent frames interpolate.

        Bind ``slider`` to scrub the frames by a slider value mapped from
        ``range``; otherwise they play over ``duration``.
        """
        if not 0 < len(frames) <= 10001:
            raise ValueError("Use 1 to 10001 frames")
        timing = dict(start=self.time, duration=_number(duration))
        if ease is not None:
            timing["ease"] = _ease(ease)
        # Keyframes are rounded to 0.001 px: far below a device pixel, and it halves tape size.
        item = dict(kind="redraw", frames=_rounded([list(f) for f in frames]), range=_point(range), timing=timing)
        if slider is not None:
            if not any(s["name"] == slider for s in self._data.get("sliders", [])):
                raise ValueError(f"Define slider {slider!r} first")
            item["slider"] = slider
        self._claim(item, name)
        self._checked_append(item)
        return self.wait(duration)

    def animate_value(
        self,
        fn: Callable[[float], Sequence[Item]],
        start: float,
        stop: float,
        *,
        frames: int = 60,
        **opts,
    ):
        """Sample ``fn(value)`` (returning primitives) for ``value`` from start to stop.

        Use with ``slider=`` and ``range=(start, stop)`` for an interactive
        ``@slider`` scene. The callable runs here; only the frames are stored.
        """
        if type(frames) is not int or not 1 <= frames <= 10000:
            raise ValueError("Use 1 to 10000 frames")
        values = [start + (stop - start) * i / frames for i in range(frames + 1)]
        return self.redraw([list(fn(v)) for v in values], **opts)

    def _checked_append(self, item):
        _json(item)
        probe = dict(version=1, title="probe", duration=max(1, _effect_end(item), self.time or 1),
                     blocks=[dict(id="b", start=0, height=540, items=[item])],
                     sliders=deepcopy(self._data.get("sliders", [])))
        for s in probe["sliders"]:
            s.pop("blockId", None)
        # A compact table or tree becomes a timed redraw at this boundary.
        prepared = validate_tape(probe)["blocks"][0]["items"][0]
        self._items.append(prepared)
        return prepared

    def add(self, *items: Union[Item, Iterable[Item]], advance=True):
        """Append raw primitives, e.g. from :func:`lyranim.proof.ProofGoalCard`.

        Their effect times are absolute. With ``advance`` the clock moves to
        the latest effect end if that is later than now.
        """
        flat: List[Item] = []
        for x in items:
            flat.extend([x] if isinstance(x, dict) else list(x))
        flat = deepcopy(flat)
        ids = {p.get("id") for p in self._items if p.get("id")}
        for p in flat:
            if p.get("id"):
                if p["id"] in ids:
                    raise ValueError(f"Duplicate item {p['id']}")
                ids.add(p["id"])
        ends = []
        for p in flat:
            ends.append(_effect_end(self._checked_append(p)))
        if advance and ends:
            self._time = max(self._time, *ends)
        return self

    def theorem_stage(self, statement=None, **options):
        """Open on a claim and pin it above the proof. Times are absolute."""
        return self.add(TheoremStage(statement, **options))

    problem_statement = theorem_stage

    def proof_goal_card(self, states, **options):
        """Add a :func:`lyranim.proof.ProofGoalCard` (times are absolute)."""
        return self.add(ProofGoalCard(states, **options))

    def calc_chain(self, initial, steps, **options):
        """Add a :func:`lyranim.proof.CalcChainBoard` (times are absolute)."""
        return self.add(CalcChainBoard(initial, steps, **options))

    # ------------------------------------------------------------ narration
    def narrate(self, text, duration=None, *, cue=None, words=None, advance=False):
        """Record narration from now. Export it with :meth:`to_webvtt`.

        ``duration`` defaults to 0.4 s per word. ``cue`` names this moment on
        the timeline (``@cue(name)`` in the track) so a transcript click seeks
        here. ``words`` gives one absolute start per word for inline WebVTT
        timestamps. Narration does not advance the clock unless ``advance``.
        """
        parts = _label(text).split()
        duration = 0.4 * len(parts) if duration is None else _positive(duration)
        start = self.time
        segment = dict(text=" ".join(parts), start=start, end=start + duration)
        if words is not None:
            if len(words) != len(parts):
                raise ValueError("Expected one offset per word")
            segment["words"] = [_number(w) for w in words]
        narration = self._data.setdefault("metadata", {}).setdefault("narration", [])
        if narration and start < narration[-1]["end"]:
            raise ValueError("Narration overlaps the previous segment")
        if cue is not None:
            existing = [c for c in self._data.get("timeline", []) if c["id"] == cue]
            if existing and existing[0]["time"] != start:
                raise ValueError("Cue already names another time")
            if not existing:
                self.cue(cue)
            segment["cue"] = cue
        to_webvtt([*narration, segment])  # validate before storing
        narration.append(segment)
        if advance:
            self.wait(duration)
        return self

    @property
    def narration(self) -> List[Dict[str, Any]]:
        return deepcopy(self._data.get("metadata", {}).get("narration", []))

    def to_webvtt(self) -> str:
        """The narration as a WebVTT track with ``@cue(name)`` anchors."""
        return to_webvtt(self.narration)

    # -------------------------------------------------------------- output
    def to_dict(self):
        end = max([self.time or 1, *(s["end"] for s in self.narration)])
        return dict(deepcopy(self._data), duration=end)

    def to_json(self, indent=None):
        return _json(self.to_dict(), indent)

    def validate(self):
        """Check the tape with the offline port of ``parseTape``; returns self."""
        validate_tape(self.to_dict())
        return self

    def save(self, path):
        Path(path).write_text(self.to_json(indent=2) + "\n", encoding="utf-8")
        return self

    def to_studio_url(self, *, base=None, **view):
        """A ``https://parvardi.github.io/lyranim/#scene=...`` permalink.

        View options: ``time``, ``rate``, ``theme``, ``mode`` and ``state``.
        The scene is inside the link, so share only public material.
        """
        return studio_url(self.to_dict(), base=base, **view)

    def to_fragment(self, **view):
        return encode_scene(self.to_dict(), **view)

    def render_poster_svg(self, **opts):
        """Return a standalone SVG string for the best candidate frame."""
        from .poster import render_poster_svg

        return render_poster_svg(self.to_dict(), **opts)

    to_poster_svg = render_poster_svg

    def audit(self, **opts):
        """Run the installed CLI's Chromium visual checks and return its report."""
        from .poster import audit

        return audit(self.to_dict(), **opts)

    def to_tikz(self, time=None, **opts):
        """A standalone LaTeX/TikZ document for one frame (default: the end)."""
        return to_tikz(self.to_dict(), time, **opts)

    def to_html_document(self, *, script=_SCRIPT, mode="cinema", time=None):
        """A complete standalone ``.html`` page."""
        return standalone_html(self.to_dict(), script=script, mode=mode, time=time)

    def to_typescript(self, *, source=None):
        """A ``.lyranim.ts`` module that exports this tape."""
        return typescript_module(self.to_dict(), source=source)

    def save_html(self, path, **opts):
        Path(path).write_text(self.to_html_document(**opts), encoding="utf-8")
        return self

    def save_tikz(self, path, time=None, **opts):
        Path(path).write_text(self.to_tikz(time, **opts), encoding="utf-8")
        return self

    def save_webvtt(self, path):
        Path(path).write_text(self.to_webvtt(), encoding="utf-8")
        return self

    def html(self, *, script=_SCRIPT, mode="cinema", time=None, height=560):
        """Return notebook HTML. Pass a trusted local JS file as a Path for offline output."""
        end = self.to_dict()["duration"]
        if time is not None and not (type(time) in (int, float) and 0 <= time <= end):
            raise ValueError("Time outside scene")
        return notebook_iframe(self.to_dict(), script=script, mode=mode, time=time, height=height)

    # ------------------------------------------------------ notebook hooks
    def _repr_html_(self):
        """JupyterLab, Notebook 7, VS Code, Colab and Quarto render this."""
        return self.html()

    def _repr_mimebundle_(self, include=None, exclude=None):
        bundle = {
            "text/html": self.html(),
            "text/plain": repr(self),
            "application/vnd.lyranim.tape.v1+json": self.to_dict(),
        }
        if include:
            bundle = {k: v for k, v in bundle.items() if k in include}
        if exclude:
            bundle = {k: v for k, v in bundle.items() if k not in exclude}
        return bundle

    def _mime_(self):
        """Marimo's display protocol."""
        return "text/html", self.html()

    def __repr__(self):
        blocks = self._data["blocks"]
        n = sum(len(b["items"]) for b in blocks)
        return f"<lyranim.Scene {self.title!r}: {n} items, {len(blocks)} block(s), {self.to_dict()['duration']:g} s>"


def from_manim(source: Union[str, Path], scene: Optional[str] = None) -> Scene:
    """Import literal ManimCE source or an explicit Path. Never import the file.

    Unsupported constructs raise ``ValueError`` listing every line-numbered
    diagnostic. Use :func:`lyranim.manim.translate` for a lenient translation
    that skips them and returns the diagnostics instead.
    """
    if isinstance(source, Path):
        if source.stat().st_size > 200000:
            raise ValueError("Scene over 200 KB")
        source = source.read_text(encoding="utf-8")
    try:
        return Scene.from_tape(convert(source, scene))
    except (
        SyntaxError,
        IndexError,
        KeyError,
        TypeError,
        AttributeError,
        ArithmeticError,
        RecursionError,
    ) as e:
        raise ValueError(f"Invalid Manim source: {e}") from e
