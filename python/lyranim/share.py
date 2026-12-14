"""Web Studio permalinks: ``#scene=`` fragments, compatible with ``src/web/share.ts``.

The fragment is UTF-8 JSON, zlib-deflated (what ``CompressionStream("deflate")``
produces), then base64url without padding. A fragment never reaches a server:
the scene travels in the link itself, so share only public material.
"""

from __future__ import annotations

import base64
import json
import math
import re
import zlib
from typing import Any, Dict, Mapping, Optional

from .validate import THEMES, validate_tape

__all__ = ["STUDIO_URL", "encode_scene", "decode_scene", "studio_url", "checked_view"]

STUDIO_URL = "https://parvardi.github.io/lyranim/"
_LIMIT = 8 * 1024 * 1024


def _point(p: Any) -> bool:
    return isinstance(p, list) and len(p) == 2 and all(type(x) in (int, float) and math.isfinite(x) for x in p)


def checked_view(data: Mapping[str, Any]) -> Dict[str, Any]:
    """Validate a ``SharedScene`` and keep only known fields, like ``checked``."""
    tape = data.get("tape")
    if not isinstance(tape, dict):
        raise ValueError("Expected a scene tape object")
    validate_tape(tape)
    time, rate, theme, mode = (data.get(k) for k in ("time", "rate", "theme", "mode"))
    state, notes, draft = (data.get(k) for k in ("state", "notes", "draft"))

    def num(x: Any) -> bool:
        return type(x) in (int, float) and math.isfinite(x)

    if (
        (time is not None and not (num(time) and 0 <= time <= tape["duration"]))
        or (rate is not None and not (num(rate) and rate > 0))
        or (theme is not None and theme not in THEMES)
        or (mode is not None and mode not in ("cinema", "classroom"))
        or (
            draft is not None
            and (
                not isinstance(draft, dict)
                or draft.get("lang") not in ("ts", "tikz", "dsl")
                or not isinstance(draft.get("source"), str)
            )
        )
    ):
        raise ValueError("Invalid shared view")
    if notes is not None:
        if not isinstance(notes, list):
            raise ValueError("Invalid notes")
        validate_tape({**tape, "strokes": notes})
    if state is not None:
        sliders = {s["name"]: s for s in tape.get("sliders", [])}
        params = state.get("params") if isinstance(state, dict) else None
        if (
            not isinstance(state, dict)
            or not _point(state.get("orbit"))
            or not isinstance(state.get("points"), dict)
            or not all(map(_point, state["points"].values()))
            or (
                state.get("orbits") is not None
                and (not isinstance(state["orbits"], dict) or not all(map(_point, state["orbits"].values())))
            )
            or not isinstance(params, dict)
            or not all(
                num(v) and k in sliders and sliders[k]["min"] <= v <= sliders[k]["max"] for k, v in params.items()
            )
        ):
            raise ValueError("Invalid shared geometry")
    out: Dict[str, Any] = {"tape": tape}
    for key, value in (
        ("time", time),
        ("rate", rate),
        ("theme", theme),
        ("mode", mode),
        ("state", state),
        ("notes", notes),
        ("draft", draft),
    ):
        if value is not None:
            out[key] = value
    return out


def encode_scene(tape: Mapping[str, Any], **view: Any) -> str:
    """Return ``#scene=...`` for a tape and optional view fields.

    View fields: ``time``, ``rate``, ``theme``, ``mode`` (cinema or classroom),
    ``state`` (``{"params", "points", "orbit"}``), ``notes`` and ``draft``.
    """
    data = checked_view({**view, "tape": dict(tape)})
    raw = json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode("utf-8")
    if len(raw) > _LIMIT:
        raise ValueError("Scene exceeds 8 MiB")
    packed = zlib.compress(raw, 9)
    return "#scene=" + base64.urlsafe_b64encode(packed).decode("ascii").rstrip("=")


def decode_scene(fragment: str) -> Dict[str, Any]:
    """Decode a ``#scene=`` fragment (or a full URL ending in one)."""
    if "#" in fragment and not fragment.startswith("#"):
        fragment = fragment[fragment.index("#") :]
    body = fragment[7:]
    if not fragment.startswith("#scene=") or len(fragment) > _LIMIT * 1.5 or not re.fullmatch(r"[A-Za-z0-9_-]+", body):
        raise ValueError("Invalid scene fragment")
    packed = base64.urlsafe_b64decode(body + "=" * (-len(body) % 4))
    inflater = zlib.decompressobj()
    raw = inflater.decompress(packed, _LIMIT + 1)
    if len(raw) > _LIMIT or inflater.unconsumed_tail:
        raise ValueError("Inflated scene exceeds 8 MiB")
    return checked_view(json.loads(raw.decode("utf-8")))


def studio_url(tape: Mapping[str, Any], *, base: Optional[str] = None, **view: Any) -> str:
    """A Web Studio link that opens this scene (and view) directly."""
    base = STUDIO_URL if base is None else base
    if not re.match(r"^https?://", base):
        raise ValueError("Expected an http(s) Studio base URL")
    return base.split("#", 1)[0] + encode_scene(tape, **view)
