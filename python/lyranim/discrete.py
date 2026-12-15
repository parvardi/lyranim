"""Snapshot-based dynamic programming and tree edits in logical pixels."""

import math
from .geometry import _add, _sub, _scale, _norm, arc_points
from ._num import numeric_text
from .scene import _number, _name, _point, _positive

__all__ = ["DPTable", "TreeStepDiff", "diff_tree"]


def _steps(frames, draw, start=0, interval=1, slider=None):
    n = len(frames)
    if not 1 <= n <= 1024 or _number(start) < 0 or not math.isfinite(_positive(interval) * n):
        raise ValueError("Invalid steps")
    item = dict(
        kind="redraw",
        discrete=True,
        range=[0, n - 1],
        frames=[draw(v, frames[max(i - 1, 0)]) for i, v in enumerate(frames)],
        timing=dict(start=start, duration=n * interval, ease="linear"),
    )
    if slider is not None:
        item["slider"] = _name(slider)
    return item


def DPTable(tables, *, center=(480, 270), cell=(92, 74), **options):
    """Return a stepped redraw. Pass rectangular snapshots with None for empty cells."""
    x, y = _point(center)
    w, h = _point(cell)

    def sequence(v):
        return isinstance(v, (list, tuple)) and bool(v)

    if not sequence(tables) or not sequence(tables[0]) or not sequence(tables[0][0]):
        raise ValueError("Empty table")
    rows, cols = len(tables[0]), len(tables[0][0])
    if w <= 12 or h <= 12 or max(rows, cols) > 128 or rows * cols * len(tables) > 100000:
        raise ValueError("Invalid table")

    def at(j, i):
        return [x + (j - cols / 2) * w, y + (i - rows / 2) * h]

    def line(a, b):
        return dict(kind="path", points=[a, b], color="muted", width=1.5)

    def snapshot(table, old):
        if (
            not sequence(table)
            or len(table) != rows
            or any(not sequence(row) or len(row) != cols for row in table)
        ):
            raise ValueError("Ragged table")
        out = [line(at(0, i), at(cols, i)) for i in range(rows + 1)]
        out.extend(line(at(j, 0), at(j, rows)) for j in range(cols + 1))
        for i, row in enumerate(table):
            for j, v in enumerate(row):
                changed = v != old[i][j]
                if changed:
                    left, top = at(j, i)
                    right, bottom = at(j + 1, i + 1)
                    out.append(
                        dict(
                            kind="path",
                            points=[
                                [left + 5, top + 5],
                                [right - 5, top + 5],
                                [right - 5, bottom - 5],
                                [left + 5, bottom - 5],
                            ],
                            closed=True,
                            width=3,
                            color="amber",
                        )
                    )
                if v is not None:
                    value = v if isinstance(v, str) else numeric_text(_number(v))
                    out.append(
                        dict(
                            kind="tex",
                            value=value,
                            at=at(j + 0.5, i + 0.5),
                            size=32,
                            color="amber" if changed else "ink",
                        )
                    )
        return out

    return _steps(tables, snapshot, **options)


def _index(nodes):
    if len(nodes) > 1024:
        raise ValueError("Tree too large")
    roots = 0
    unique = {}
    for n in nodes:
        k = n["id"]
        if not k or not isinstance(k, str) or k in unique or not isinstance(n.get("label", ""), str):
            raise ValueError("Expected a unique node ID")
        if "parent" not in n:
            roots += 1
        _point(n["at"])
        unique[k] = n
    if nodes and roots != 1:
        raise ValueError("Expected one root")
    seen = set()
    for node in nodes:
        p = node
        trail = set()
        while p["id"] not in seen:
            if p["id"] in trail:
                raise ValueError("Cyclic tree")
            trail.add(p["id"])
            if "parent" not in p:
                break
            if p["parent"] not in unique:
                raise ValueError("Missing parent")
            p = unique[p["parent"]]
        seen.update(trail)
    return unique


def diff_tree(before, after):
    """Compare node IDs, geometry, parent relationships and labels in input order."""
    a, b = _index(before), _index(after)
    stay = [k for k in b if k in a]
    return dict(
        added=[k for k in b if k not in a],
        removed=[k for k in a if k not in b],
        moved=[k for k in stay if list(b[k]["at"]) != list(a[k]["at"])],
        reparented=[k for k in stay if b[k].get("parent") != a[k].get("parent")],
        updated=[k for k in stay if b[k].get("label") != a[k].get("label")],
    )


def TreeStepDiff(trees, **options):
    """Mark edits and former parents of removed nodes with a second rim."""
    if sum(map(len, trees)) > 20000:
        raise ValueError("Tree sequence too large")

    def snapshot(tree, old):
        delta = diff_tree(old, tree)
        changed = {n for ids in delta.values() for n in ids}
        changed.update(n["parent"] for n in old if n["id"] in delta["removed"] and "parent" in n)
        at = {n["id"]: list(n["at"]) for n in tree}
        out = []
        for node in tree:
            key = node["id"]
            p = at[key]
            active = key in changed
            color = "amber" if active else "cyan"
            if "parent" in node:
                q = at[node["parent"]]
                d = _sub(q, p)
                if not _norm(d):
                    raise ValueError("Coincident endpoints")
                gap = _scale(_scale(d, 1 / _norm(d)), 34)
                out.append(
                    dict(
                        kind="path",
                        points=[_add(p, gap), _sub(q, gap)],
                        color=color,
                        width=4 if active else 2,
                    )
                )

            def rim(r):
                points = [
                    [math.floor(x + 0.5), math.floor(y + 0.5)] for x, y in arc_points(p, r, 0, math.tau, 20)
                ]
                return dict(kind="path", closed=True, color=color, points=points)

            out.append(rim(28))
            out.append(dict(kind="tex", value=node.get("label", key), at=p, size=30))
            if active:
                out.append(rim(34))
        return out

    return _steps(trees, snapshot, **options)
