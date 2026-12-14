"""Proof-layout builders ported from ``src/proof/index.ts``.

Each function returns a list of primitives (dicts) for
:meth:`lyranim.Scene.add`. Layout constants, timing and the order of items
match the TypeScript builders, so the same input yields the same tape.

One documented difference: TypeScript tokenizes TeX with KaTeX to fill a
``match`` effect's ``highlight`` ids. Python has no KaTeX, so Python output
omits ``highlight`` unless you pass explicit ``highlight_ids``. The player
then shows the rewrite without emphasizing the changed terms.
"""

from __future__ import annotations

import copy
import math
from typing import Any, Dict, List, Mapping, Optional, Sequence, TypedDict, Union

from .geometry import cubic_path

__all__ = [
    "GoalState",
    "CalculationStep",
    "CaseNode",
    "ProofGoalCard",
    "CalcChainBoard",
    "CaseSplitTree",
    "InductionTree",
    "lean_anchor",
]

Primitive = Dict[str, Any]


class _Anchor(TypedDict, total=False):
    reason: Dict[str, Any]
    sourceSpan: Dict[str, int]


class GoalState(_Anchor, total=False):
    at: float
    tactic: str
    hypotheses: List[Union[str, Dict[str, str]]]
    goal: Optional[str]
    summary: str
    remaining: int
    highlight_ids: List[str]


class CalculationStep(_Anchor, total=False):
    at: float
    relation: str
    tex: str
    by: str
    bound: bool


class CaseNode(_Anchor, total=False):
    tex: str
    at: float
    closed: bool
    children: List["CaseNode"]


def _finite(*xs: float) -> None:
    if not all(type(x) in (int, float) and math.isfinite(x) for x in xs):
        raise ValueError("Expected finite numbers")


def _times(times: Sequence[float]) -> None:
    if not 1 <= len(times) <= 2048:
        raise ValueError("Invalid subdivision count")
    for i, t in enumerate(times):
        if type(t) not in (int, float) or not math.isfinite(t) or t < 0 or (i and t <= times[i - 1]):
            raise ValueError("Proof steps must have increasing nonnegative times")


def _anchor(s: Mapping[str, Any]) -> Dict[str, Any]:
    return {k: copy.deepcopy(s[k]) for k in ("reason", "sourceSpan") if s.get(k) is not None}


def _span(s: Mapping[str, Any]) -> Dict[str, Any]:
    return {"sourceSpan": dict(s["sourceSpan"])} if s.get("sourceSpan") is not None else {}


def _reveal(start: float, duration: float = 0.38, end: Optional[float] = None) -> List[Dict[str, Any]]:
    effects: List[Dict[str, Any]] = []
    if start > 0:
        effects.append(
            {
                "kind": "write",
                "start": start,
                "duration": min(duration, (math.inf if end is None else end) - start),
                "ease": "smooth",
            }
        )
    if end is not None:
        effects.append({"kind": "fade", "start": end, "duration": 0})
    return effects


def _panel(opts: Dict[str, Any], x0: float, y0: float, w0: float):
    x, y = opts.get("at") or (x0, y0)
    width = opts.get("width", w0)
    size = opts.get("size", 22)
    line_height = opts.get("line_height", 2 * size)
    duration = opts.get("duration", 0.38)
    _finite(x, y, width, size, line_height, duration)
    if min(width, size, line_height) <= 0 or duration < 0:
        raise ValueError("Invalid proof panel")
    return x, y, width, size, line_height, duration


def _prim(kind: str, value_or_points: Any, at: Any = None, **opts: Any) -> Primitive:
    if kind == "path":
        out: Primitive = {"kind": "path", "points": [list(p) for p in value_or_points]}
    else:
        out = {"kind": kind, "value": value_or_points, "at": [at[0], at[1]]}
    out.update({k: v for k, v in opts.items() if v is not None})
    return out


def lean_anchor(source: str, start: int, end: Optional[int] = None, title: str = "Lean source") -> Dict[str, Any]:
    """Anchor a step to one-based inclusive Lean lines.

    ``sourceSpan`` uses UTF-16 offsets with an exclusive end, like the
    browser, so CRLF and astral characters land on the same span.
    """
    end = start if end is None else end
    lines = source.split("\n")
    if type(start) is not int or type(end) is not int or start < 1 or end < start or end > len(lines):
        raise ValueError("Invalid Lean source range")
    lean = "\n".join(lines[start - 1 : end])
    if lean.endswith("\r"):
        lean = lean[:-1]

    def u16(s: str) -> int:
        return len(s.encode("utf-16-le")) // 2

    offset = sum(u16(s) + 1 for s in lines[: start - 1])
    return {
        "sourceSpan": {"start": offset, "end": offset + u16(lean)},
        "reason": {"title": title, "lines": {"start": start, "end": end}, "lean": lean},
    }


def ProofGoalCard(states: Sequence[GoalState], **options: Any) -> List[Primitive]:
    """Expand Lean-style tactic states into a card of selectable primitives.

    Options: ``at``, ``width``, ``size``, ``line_height``, ``duration``,
    ``solved_text``. Each state needs ``at`` (seconds), ``tactic`` and
    ``goal`` (``None`` once solved).
    """
    states: List[Dict[str, Any]] = [dict(s) for s in states]  # type: ignore[no-redef]
    _times([s["at"] for s in states])
    x, y, w, size, h, duration = _panel(options, 80, 80, 400)
    rows = [
        [v if isinstance(v, str) else v["name"] + " : " + v["tex"] for v in s.get("hypotheses") or []]
        for s in states
    ]
    biggest = max([1, *(len(r) for r in rows)])
    top = y + 1.4 * h
    rule = top + (biggest - 0.35) * h
    goal_y = rule + 0.84 * h
    out: List[Primitive] = [
        _prim(
            "path",
            [[x, y], [x + w, y], [x + w, goal_y + 0.88 * h], [x, goal_y + 0.88 * h]],
            closed=True,
            color="major",
            width=1.35,
            fill="minor",
            fillOpacity=0.36,
        ),
        _prim("path", [[x + 18, rule], [x + w - 18, rule]], color="major", width=1.4),
    ]
    current: Optional[Primitive] = None
    for i, s in enumerate(states):
        nxt = states[i + 1]["at"] if i + 1 < len(states) else None
        goal = s.get("goal")
        remaining = s.get("remaining", 0 if goal is None else 1)
        if type(remaining) is not int or remaining < 0 or (remaining == 0) != (goal is None):
            raise ValueError("Inconsistent pending goal count")
        at = s["at"]
        status = "1 GOAL" if remaining == 1 else f"{remaining} GOALS"
        out.append(
            _prim(
                "text",
                status,
                [x + 20, y + 0.59 * h],
                size=13,
                weight=650,
                tracking=1.2,
                color="muted" if remaining else "emerald",
                align="left",
                effects=_reveal(at, 0, nxt),
                **_span(s),
            )
        )
        out.append(
            _prim(
                "text",
                s["tactic"],
                [x + w - 20, y + 0.59 * h],
                size=15,
                family="mono",
                color="amber",
                align="right",
                effects=_reveal(at, 0, nxt),
                **_anchor(s),
            )
        )
        for j, v in enumerate(rows[i]):
            added = i > 0 and v not in rows[i - 1]
            py = top + j * h
            if added:
                out.append(
                    _prim(
                        "path",
                        [[x + 13, py - 0.28 * h], [x + 13, py + 0.28 * h]],
                        color="emerald",
                        width=3,
                        effects=_reveal(at, duration, nxt),
                    )
                )
            out.append(
                _prim(
                    "tex",
                    v,
                    [x + 26, py],
                    size=size,
                    align="left",
                    reveal="scale",
                    color="emerald" if added else "ink",
                    effects=_reveal(at, duration, nxt) if added or i == 0 else _reveal(at, 0, nxt),
                    **_span(s),
                )
            )
        if goal is None:
            if current is not None:
                current["effects"].append({"kind": "fade", "start": at, "duration": 0})
            current = None
            if s.get("summary"):
                out.append(
                    _prim(
                        "tex",
                        s["summary"],
                        [x + w / 2, top + ((biggest - 1) * h) / 2],
                        reveal="scale",
                        size=size,
                        effects=_reveal(at, duration, nxt),
                        **_span(s),
                    )
                )
            out.append(
                _prim(
                    "text",
                    options.get("solved_text", "No goals remaining"),
                    [x + 22, goal_y],
                    reveal="scale",
                    size=size * 0.92,
                    color="emerald",
                    align="left",
                    weight=600,
                    effects=_reveal(at, duration, nxt),
                    **_span(s),
                )
            )
            continue
        if not goal.strip():
            raise ValueError("Empty goal")
        value = "\\vdash\\; " + goal
        if current is None:
            current = _prim(
                "tex",
                value,
                [x + 22, goal_y],
                size=size,
                align="left",
                effects=[e for e in _reveal(at, duration, nxt) if e["kind"] != "fade"],
                **_span(s),
            )
            out.append(current)
        else:
            prev = "\\vdash\\; " + str(states[i - 1]["goal"])  # non-None: a card is open
            if prev != value or s.get("sourceSpan"):
                effect = {
                    "kind": "match",
                    "start": at,
                    "duration": 0 if prev == value else min(duration, (math.inf if nxt is None else nxt) - at),
                    "ease": "smooth",
                    "pathArc": 0.3,
                    "unmatched": "scale",
                    "tex": value,
                }
                effect.update(_span(s))
                if s.get("highlight_ids"):
                    effect["highlight"] = list(s["highlight_ids"])
                current["effects"].append(effect)
    return out


_RELATIONS = {"≤": "\\le", "≡": "\\equiv", "≥": "\\ge"}


def CalcChainBoard(initial: str, steps: Sequence[CalculationStep], **options: Any) -> List[Primitive]:
    """Aligned calculation chain with relation column, reasons and bound rules.

    Options: ``at``, ``width``, ``size``, ``line_height``, ``duration``,
    ``start``, plus an optional ``reason``/``sourceSpan`` for the first line.
    """
    steps: List[Dict[str, Any]] = [dict(s) for s in steps]  # type: ignore[no-redef]
    _times([s["at"] for s in steps])
    x, y, w, size, h, duration = _panel(options, 60, 105, 510)
    start = options.get("start", 0)
    if not initial.strip() or start > steps[0]["at"] or start < 0:
        raise ValueError("Invalid initial calculation")
    col = x + size * 1.75
    out = [
        _prim(
            "tex",
            initial,
            [col, y],
            size=size,
            align="left",
            reveal="scale",
            effects=_reveal(start, duration),
            **_anchor(options),
        )
    ]
    for i, s in enumerate(steps):
        py = y + (i + 1) * h
        rel = _RELATIONS.get(s["relation"], s["relation"])
        if rel not in ("=", "\\le", "\\leq", "<", "\\equiv", "\\ge", ">") or not s["tex"].strip():
            raise ValueError("Invalid calculation step")

        def common(**extra: Any) -> Dict[str, Any]:
            d = {"size": size, "effects": _reveal(s["at"], duration), "reveal": "scale", **_span(s)}
            d.update(extra)
            return d

        out.append(_prim("tex", rel, [x + size * 0.77, py], **common(color="cyan")))
        reason = None if s.get("by") else copy.deepcopy(s.get("reason"))
        out.append(_prim("tex", s["tex"], [col, py], **common(align="left", reason=reason)))
        if s.get("by"):
            out.append(
                _prim(
                    "text",
                    s["by"],
                    [x + w - 10, py],
                    reveal="scale",
                    size=15,
                    align="right",
                    color="amber",
                    weight=550,
                    effects=_reveal(s["at"], duration),
                    **_anchor(s),
                )
            )
        if s.get("bound"):
            pad = 0.43 * h
            for d in (-1, 1):
                out.append(
                    _prim(
                        "path",
                        [[x + 4, py + d * pad], [x + w, py + d * pad]],
                        color="emerald",
                        width=1.7,
                        effects=_reveal(s["at"] + duration * 0.36, duration),
                    )
                )
    return out


def CaseSplitTree(root: Union[CaseNode, Mapping[str, Any]], **options: Any) -> List[Primitive]:
    """A case analysis tree with docked arrows; closed branches turn emerald."""
    x, y, width, size, line_height, duration = _panel(options, 60, 100, 840)
    key_root = options.get("id", "case" + str(abs(round(x * 10000 + y))))
    start = options.get("start", 0)
    delay = options.get("delay", 0.75)
    gap = options.get("line_height", line_height * 2)
    weights: Dict[int, int] = {}
    total = 0

    def visit(node: Mapping[str, Any], depth: int = 0) -> int:
        nonlocal total
        total += 1
        if total > 512 or depth > 32 or not node["tex"].strip():
            raise ValueError("Invalid case tree")
        n = sum(visit(c, depth + 1) for c in node.get("children") or []) or 1
        weights[id(node)] = n
        return n

    tree: Dict[str, Any] = copy.deepcopy(dict(root))
    unit = width / visit(tree)
    out: List[Primitive] = []
    serial = 0

    def draw(n, left, depth, parent=None, previous=start):
        nonlocal serial
        w = unit * weights[id(n)]
        p = [left + w / 2, y + depth * gap]
        key = f"{key_root}-{serial}"
        serial += 1
        begin = n.get("at", previous + delay if parent else start)
        if not math.isfinite(begin) or begin < previous:
            raise ValueError("Case revealed before parent")
        color = "emerald" if n.get("closed") else ("cyan" if depth else "ink")
        label = _prim("tex", n["tex"], p, id=key, color=color, size=size, effects=_reveal(begin, duration), **_anchor(n))
        if parent is not None:
            u, v = parent["at"]
            mid = (p[1] + v) / 2
            out.append(
                {
                    **cubic_path([[[u, v], [u, mid], [p[0], mid], p]]),
                    "width": 1.65,
                    "color": "emerald" if n.get("closed") else "muted",
                    "arrow": True,
                    "tip": "stealth",
                    "dock": {"from": parent["id"], "to": key, "pad": 8},
                    "effects": _reveal(max(previous, begin - duration), duration),
                    **_span(n),
                }
            )
        out.append(label)
        for child in n.get("children") or []:
            draw(child, left, depth + 1, label, begin)
            left += unit * weights[id(child)]

    draw(tree, x, 0)
    return out


def InductionTree(theorem: CaseNode, base: CaseNode, step: CaseNode, hypothesis: Optional[CaseNode] = None, **options):
    branch: Dict[str, Any] = dict(step)
    if hypothesis is not None:
        branch["children"] = [hypothesis, *(branch.get("children") or [])]
    return CaseSplitTree({**theorem, "children": [base, branch]}, **options)
