"""Build v1 tapes in seconds and logical CSS pixels. Rendering stays in the browser."""

from __future__ import annotations

from copy import deepcopy
from html import escape
import json
import math
from pathlib import Path
import re
from urllib.parse import urlsplit

from ._manim import convert

_SCRIPT = "https://parvardi.github.io/lyranim/lyranim-autoload.global.js"
_THEMES = ("obsidian-cinema", "warm-monograph")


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


def _json(data, indent=None):
    return json.dumps(
        data,
        ensure_ascii=False,
        allow_nan=False,
        indent=indent,
        separators=None if indent else (",", ":"),
    )


class Scene:
    """Chain drawing and timing calls. Use to_dict() for a detached, editable copy."""

    def __init__(
        self, title="Untitled", *, theme="obsidian-cinema", source=None, metadata=None
    ):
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
        if (
            not isinstance(data, dict)
            or data.get("version") != 1
            or not data.get("blocks")
        ):
            raise ValueError("Expected a v1 tape")
        result = cls(data.get("title"), theme=data.get("theme", _THEMES[0]))
        result._time = _positive(data.pop("duration", None))
        result._data = data
        _json(data)
        return result

    @property
    def time(self):
        return self._time

    @property
    def _items(self):
        return self._data["blocks"][-1]["items"]

    def block(self, name, title=None, *, height=540):
        blocks = self._data["blocks"]
        block = dict(
            id=_name(name), start=self.time, height=_positive(height), items=[]
        )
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

    def _effect(self, item, kind, duration, **values):
        start = self.time
        self.wait(duration)
        item.setdefault("effects", []).append(
            dict(kind=kind, start=start, duration=duration, **values)
        )
        return self

    def _draw(self, item, duration, name, style):
        if style.keys() & {"kind", "effects", "id", "at", "points", "value"}:
            raise ValueError("Reserved style key")
        if name is not None:
            if any(p.get("id") == name for p in self._items):
                raise ValueError("Duplicate item")
            item["id"] = _name(name)
        item.update(deepcopy(style))
        _json(item)
        self._effect(
            item, "write" if item["kind"] in ("tex", "text") else "create", duration
        )
        self._items.append(item)
        return self

    def tex(self, value, at=(480, 270), *, name=None, duration=1, size=48, **style):
        return self._draw(
            dict(kind="tex", value=_label(value), at=_point(at), size=_positive(size)),
            duration,
            name,
            style,
        )

    def text(self, value, at=(480, 270), *, name=None, duration=1, size=24, **style):
        return self._draw(
            dict(kind="text", value=_label(value), at=_point(at), size=_positive(size)),
            duration,
            name,
            style,
        )

    def dot(self, at, *, name=None, duration=0.35, radius=6, draggable=False, **style):
        if draggable and name is None:
            raise ValueError("A draggable dot needs a name")
        return self._draw(
            dict(
                kind="dot",
                at=_point(at),
                radius=_positive(radius),
                draggable=bool(draggable),
            ),
            duration,
            name,
            style,
        )

    def path(self, points, *, name=None, duration=1, width=3, **style):
        points = [_point(p) for p in points]
        if len(points) < 2:
            raise ValueError("Path needs two or more points")
        return self._draw(
            dict(kind="path", points=points, width=_positive(width)),
            duration,
            name,
            style,
        )

    def line(self, a, b, **opts):
        return self.path([a, b], **opts)

    def circle(self, center, radius, *, steps=128, **opts):
        x, y = _point(center)
        _positive(radius)
        if type(steps) is not int or not 3 <= steps <= 10000:
            raise ValueError("Expected 3 to 10000 vertices")
        angles = (math.tau * i / steps for i in range(steps))
        return self.path(
            [(x + radius * math.cos(t), y + radius * math.sin(t)) for t in angles],
            closed=True,
            **opts,
        )

    def _get(self, name):
        _name(name)
        for item in self._items:
            if item.get("id") == name:
                return item
        raise ValueError(f"Unknown item in the current block: {name}")

    def match(self, name, value, *, duration=1, path_arc=0, trail=False):
        item = self._get(name)
        if item["kind"] != "tex" or abs(_number(path_arc)) >= math.tau:
            raise ValueError("Match needs math and an arc shorter than a turn")
        return self._effect(
            item,
            "match",
            duration,
            tex=_label(value),
            pathArc=path_arc,
            trail=bool(trail),
        )

    def move(self, name, to, *, duration=1, path_arc=0):
        if abs(_number(path_arc)) >= math.tau:
            raise ValueError("Arc must be shorter than a turn")
        return self._effect(
            self._get(name), "move", duration, to=_point(to), pathArc=path_arc
        )

    def fade(self, name, duration=1):
        return self._effect(self._get(name), "fade", duration)

    def indicate(self, name, duration=1):
        return self._effect(self._get(name), "indicate", duration)

    def to_dict(self):
        return dict(deepcopy(self._data), duration=self.time or 1)

    def to_json(self, indent=None):
        return _json(self.to_dict(), indent)

    def save(self, path):
        Path(path).write_text(self.to_json(indent=2) + "\n", encoding="utf-8")
        return self

    def html(self, *, script=_SCRIPT, mode="cinema", time=None, height=560):
        """Return notebook HTML. Pass a trusted local JS file as a Path for offline output."""
        if mode not in ("cinema", "classroom", "scroll"):
            raise ValueError("Unknown mode")
        if type(height) is not int or not 100 <= height <= 4096:
            raise ValueError("Invalid height")
        end = self.time or 1
        time = end if time is None else _number(time)
        if not 0 <= time <= end:
            raise ValueError("Time outside scene")
        if isinstance(script, Path):
            code = re.sub(
                r"</script",
                r"<\\/script",
                script.read_text(encoding="utf-8"),
                flags=re.I,
            )
            loader = f"<script>{code}</script>"
        else:
            url = urlsplit(script)
            if url.scheme != "https" or not url.netloc:
                raise ValueError("Expected an HTTPS renderer or a local Path")
            loader = f'<script src="{escape(script, quote=True)}"></script>'
        data = (
            self.to_json()
            .replace("&", r"\u0026")
            .replace("<", r"\u003c")
            .replace(">", r"\u003e")
        )
        document = (
            '<!doctype html><meta charset="utf-8"><style>body{margin:0}</style>'
            f'<lyranim-player mode="{mode}" time="{time}"><script type="application/json">'
            f"{data}</script></lyranim-player>{loader}"
        )
        title = escape(self._data["title"], quote=True)
        return (
            f'<iframe title="{title}" sandbox="allow-scripts allow-downloads" '
            f'style="display:block;width:100%;border:0" height="{height}" '
            f'srcdoc="{escape(document, quote=True)}"></iframe>'
        )

    def _repr_html_(self):
        return self.html()


def from_manim(source: str | Path, scene: str | None = None) -> Scene:
    """Import literal ManimCE source or an explicit Path. Never import the file."""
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
