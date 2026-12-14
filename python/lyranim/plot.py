"""Data axes for scientific plots: map data coordinates to logical pixels.

``Axes`` is a pure mapping plus primitive generators. It never stores
callables in a tape: :meth:`Axes.graph` samples a Python function into a
polyline, and :meth:`Axes.items` returns the frame, ticks and labels as
primitives for :meth:`lyranim.Scene.add`.
"""

from __future__ import annotations

import math
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple

__all__ = ["Axes", "nice_ticks"]


def nice_ticks(lo: float, hi: float, target: int = 6) -> List[float]:
    """Round tick positions (1, 2, 5 × 10^k spacing) covering [lo, hi]."""
    if not (math.isfinite(lo) and math.isfinite(hi) and hi > lo):
        raise ValueError("Expected an increasing finite range")
    raw = (hi - lo) / max(1, target)
    mag = 10 ** math.floor(math.log10(raw))
    step = next(m * mag for m in (1, 2, 5, 10) if m * mag >= raw)
    first = math.ceil(lo / step - 1e-9) * step
    out, k = [], 0
    while first + k * step <= hi + 1e-9 * step:
        v = first + k * step
        out.append(0.0 if abs(v) < 1e-12 * step else round(v, 12))
        k += 1
    return out


def _fmt(v: float) -> str:
    return f"{v:.6g}"


class Axes:
    """Cartesian axes occupying a pixel rectangle; y up in data, down on screen."""

    def __init__(
        self,
        x_range: Sequence[float],
        y_range: Sequence[float],
        *,
        at: Sequence[float] = (90, 40),
        size: Sequence[float] = (780, 460),
    ):
        (self.x0, self.x1), (self.y0, self.y1) = map(float, x_range[:2]), map(float, y_range[:2])
        if not (self.x1 > self.x0 and self.y1 > self.y0):
            raise ValueError("Ranges must increase")
        self.left, self.top = float(at[0]), float(at[1])
        self.width, self.height = float(size[0]), float(size[1])
        if not (self.width > 0 and self.height > 0):
            raise ValueError("Axes need a positive size")

    def c2p(self, x: float, y: float) -> List[float]:
        """Data coordinates to logical pixels (Manim's ``coords_to_point``)."""
        return [
            self.left + (x - self.x0) / (self.x1 - self.x0) * self.width,
            self.top + (self.y1 - y) / (self.y1 - self.y0) * self.height,
        ]

    def p2c(self, px: float, py: float) -> List[float]:
        return [
            self.x0 + (px - self.left) / self.width * (self.x1 - self.x0),
            self.y1 - (py - self.top) / self.height * (self.y1 - self.y0),
        ]

    def graph(
        self, fn: Callable[[float], float], x_range: Optional[Sequence[float]] = None, *, samples: int = 200
    ) -> List[List[float]]:
        """Sample ``fn`` into pixels. Raises on non-finite values."""
        a, b = (self.x0, self.x1) if x_range is None else x_range[:2]
        if type(samples) is not int or not 1 <= samples <= 100000:
            raise ValueError("Use 1 to 100000 samples")
        out = []
        for i in range(samples + 1):
            x = a + (b - a) * i / samples
            y = float(fn(x))
            if not math.isfinite(y):
                raise ValueError(f"Non-finite value at x={x}")
            out.append(self.c2p(x, y))
        return out

    def polyline(self, points: Sequence[Sequence[float]]) -> List[List[float]]:
        """Map data points (e.g. an RK45 orbit) to pixels."""
        return [self.c2p(p[0], p[1]) for p in points]

    def items(
        self,
        *,
        color: str = "muted",
        grid: bool = True,
        labels: bool = True,
        x_label: Optional[str] = None,
        y_label: Optional[str] = None,
        start: float = 0,
        duration: float = 0.8,
    ) -> List[Dict[str, Any]]:
        """Frame, optional grid, zero axes, ticks and tick labels as primitives."""
        fx = {"kind": "create", "start": start, "duration": duration}
        out: List[Dict[str, Any]] = []
        xt, yt = nice_ticks(self.x0, self.x1), nice_ticks(self.y0, self.y1)
        r, b = self.left + self.width, self.top + self.height
        if grid:
            for x in xt:
                px = self.c2p(x, 0)[0]
                out.append({"kind": "path", "points": [[px, self.top], [px, b]], "color": "minor", "width": 1, "effects": [dict(fx)]})
            for y in yt:
                py = self.c2p(0, y)[1]
                out.append({"kind": "path", "points": [[self.left, py], [r, py]], "color": "minor", "width": 1, "effects": [dict(fx)]})
        ax_y = self.c2p(0, min(max(0.0, self.y0), self.y1))[1]
        ax_x = self.c2p(min(max(0.0, self.x0), self.x1), 0)[0]
        out.append({"kind": "path", "points": [[self.left, ax_y], [r, ax_y]], "color": color, "width": 1.6, "arrow": True, "effects": [dict(fx)]})
        out.append({"kind": "path", "points": [[ax_x, b], [ax_x, self.top]], "color": color, "width": 1.6, "arrow": True, "effects": [dict(fx)]})
        if labels:
            write = {"kind": "write", "start": start + duration, "duration": 0.3}
            for x in xt:
                if x == 0 and self.x0 < 0 < self.x1:
                    continue
                out.append({"kind": "text", "value": _fmt(x), "at": [self.c2p(x, 0)[0], ax_y + 16], "size": 13, "color": color, "family": "mono", "effects": [dict(write)]})
            for y in yt:
                if y == 0 and self.y0 < 0 < self.y1:
                    continue
                out.append({"kind": "text", "value": _fmt(y), "at": [ax_x - 8, self.c2p(0, y)[1]], "size": 13, "color": color, "family": "mono", "align": "right", "effects": [dict(write)]})
        if x_label:
            out.append({"kind": "tex", "value": x_label, "at": [r + 4, ax_y - 18], "size": 22, "align": "right", "effects": [{"kind": "write", "start": start + duration, "duration": 0.4}]})
        if y_label:
            out.append({"kind": "tex", "value": y_label, "at": [ax_x + 10, self.top + 4], "size": 22, "align": "left", "effects": [{"kind": "write", "start": start + duration, "duration": 0.4}]})
        return out

    def bounds(self) -> Tuple[float, float, float, float]:
        return self.x0, self.x1, self.y0, self.y1
