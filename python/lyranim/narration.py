"""Narration words, WebVTT export and a port of the browser's WebVTT reader.

All times are seconds. ``to_webvtt`` writes tracks that ``parseWebVTT`` in
``src/player/narration.ts`` (and :func:`parse_webvtt` here) reads back to the
same words, cue anchors included. Timestamps are rounded to milliseconds, as
WebVTT requires.
"""

from __future__ import annotations

import math
import re
from typing import Dict, Iterable, List, Optional, Sequence, TypedDict

__all__ = ["NarrationWord", "word_offsets", "parse_webvtt", "to_webvtt", "timestamp"]

_ID = re.compile(r"^[A-Za-z][\w-]{0,79}$")


class _Word(TypedDict):
    text: str
    start: float
    end: float


class NarrationWord(_Word, total=False):
    cue: str


def _validate(words: Sequence[NarrationWord]) -> List[NarrationWord]:
    if len(words) > 100000:
        raise ValueError("Transcript is too long")
    last = 0.0
    for w in words:
        if (
            not isinstance(w.get("text"), str)
            or not w["text"].strip()
            or not all(type(w.get(k)) in (int, float) and math.isfinite(w[k]) for k in ("start", "end"))
            or w["start"] < last
            or w["end"] <= w["start"]
            or ("cue" in w and not (isinstance(w["cue"], str) and _ID.match(w["cue"])))
        ):
            raise ValueError("Expected ordered, non-overlapping narration words in seconds")
        last = w["end"]
    return list(words)


def word_offsets(text: str, starts: Sequence[float], end: float, cue: Optional[str] = None) -> List[NarrationWord]:
    """One absolute start per whitespace-delimited word, like ``wordOffsets``."""
    parts = text.split()
    if not parts or len(parts) != len(starts):
        raise ValueError("Expected one offset per word")
    out: List[NarrationWord] = []
    for i, w in enumerate(parts):
        word: NarrationWord = {"text": w, "start": starts[i], "end": starts[i + 1] if i + 1 < len(starts) else end}
        if i == 0 and cue is not None:
            word["cue"] = cue
        out.append(word)
    return _validate(out)


def timestamp(seconds: float) -> str:
    """WebVTT time: ``MM:SS.mmm`` below an hour, else ``HH:MM:SS.mmm``."""
    if not (math.isfinite(seconds) and seconds >= 0):
        raise ValueError("Invalid time")
    ms = round(seconds * 1000)
    h, rest = divmod(ms, 3600000)
    m, rest = divmod(rest, 60000)
    s, ms = divmod(rest, 1000)
    core = f"{m:02d}:{s:02d}.{ms:03d}"
    return f"{h:02d}:{core}" if h else core


def _seconds(raw: str) -> float:
    m = re.match(r"^(?:(\d{2,}):)?([0-5]\d):([0-5]\d\.\d{3})$", raw)
    if not m:
        raise ValueError("Invalid WebVTT timestamp " + raw)
    return int(m.group(1) or 0) * 3600 + int(m.group(2)) * 60 + float(m.group(3))


_ENTITIES = {"lt": "<", "gt": ">", "amp": "&", "nbsp": " ", "lrm": "‎", "rlm": "‏"}


def _plain(s: str) -> str:
    s = re.sub(r"<[^>]*>", "", s)
    return re.sub(r"&(lt|gt|amp|nbsp|lrm|rlm);", lambda m: _ENTITIES[m.group(1)], s)


def _escape(s: str) -> str:
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def parse_webvtt(source: str) -> List[NarrationWord]:
    """Split captions at inline timestamps, interpolating unmarked words."""
    if not isinstance(source, str) or len(source) > 4000000:
        raise ValueError("Invalid WebVTT input")
    text = re.sub(r"\r\n?", "\n", source.lstrip("﻿")).strip()
    blocks = re.split(r"\n(?:[ \t]*\n)+", text)
    if not re.match(r"^WEBVTT(?:[ \t].*)?(?:\n|$)", blocks[0]) or "-->" in blocks[0]:
        raise ValueError("Expected WebVTT header and blank line")
    out: List[NarrationWord] = []
    marker = re.compile(r"^@cue\(([^)]*)\)(?:\s+|$)")
    for block in blocks[1:]:
        if re.match(r"^(?:NOTE|STYLE|REGION)(?:\s|$)", block):
            continue
        lines = block.split("\n")
        name = "" if "-->" in lines[0] else lines.pop(0)
        timing = re.match(r"^(\S+)[ \t]+-->[ \t]+(\S+)(?:[ \t].*)?$", (lines.pop(0) if lines else "").strip())
        if not timing:
            raise ValueError("Invalid WebVTT timing")
        start = _seconds(timing.group(1))
        end = _seconds(timing.group(2))
        if not start < end:
            raise ValueError("Empty or reversed WebVTT cue")
        found = marker.match(name.strip())
        state = {"from": start, "cue": found.group(1) if found else None}
        body = " ".join(lines).strip()
        m = marker.match(body)
        if m:
            state["cue"] = m.group(1)
            body = body[m.end() :]

        def emit(raw: str, until: float) -> None:
            content = _plain(raw).strip()
            if until < state["from"] or until > end or (content and until == state["from"]):
                raise ValueError("Invalid inline timestamp")
            if content:
                parts = content.split()
                a = state["from"]

                def at(i: int) -> float:
                    return until if i == len(parts) else a + (until - a) * i / len(parts)

                if len(parts) + len(out) > 100000:
                    raise ValueError("Transcript is too long")
                for i, p in enumerate(parts):
                    w: NarrationWord = {"text": p, "start": at(i), "end": at(i + 1)}
                    if state["cue"] is not None:
                        w["cue"] = state["cue"]
                    out.append(w)
                    state["cue"] = None
            state["from"] = until

        offset = 0
        for m in re.finditer(r"<(\d[^>]*)>", body):
            emit(body[offset : m.start()], _seconds(m.group(1)))
            offset = m.end()
        emit(body[offset:], end)
        if state["cue"] is not None:
            raise ValueError("Missing text for named cue")
    if not out:
        raise ValueError("Empty WebVTT transcript")
    return _validate(out)


def to_webvtt(segments: Iterable[Dict[str, object]]) -> str:
    """Write narration segments as WebVTT.

    Each segment has ``text``, ``start`` and ``end`` (seconds), an optional
    ``cue`` id and optional ``words``: one absolute start per word. Words with
    explicit starts get inline timestamps; otherwise the reader spaces them
    evenly across the segment.
    """
    lines = ["WEBVTT", ""]
    last = 0.0
    for seg in segments:
        text, start, end = str(seg["text"]), float(seg["start"]), float(seg["end"])  # type: ignore[arg-type]
        words = text.split()
        if not words:
            raise ValueError("Empty narration segment")
        if round(start * 1000) < round(last * 1000) or round(end * 1000) <= round(start * 1000):
            raise ValueError("Narration segments must be ordered and non-empty in milliseconds")
        cue = seg.get("cue")
        if cue is not None:
            if not (isinstance(cue, str) and _ID.match(cue)):
                raise ValueError("Invalid cue id")
            lines.append(f"@cue({cue})")
        lines.append(f"{timestamp(start)} --> {timestamp(end)}")
        starts = seg.get("words")
        if starts:
            starts = [float(s) for s in starts]  # type: ignore[union-attr]
            if len(starts) != len(words):
                raise ValueError("Expected one offset per word")
            ms = [round(s * 1000) for s in starts]
            if ms[0] != round(start * 1000) or any(b <= a for a, b in zip(ms, ms[1:])) or ms[-1] >= round(end * 1000):
                raise ValueError("Word offsets must increase inside the segment, from its start")
            body = _escape(words[0])
            for w, s in zip(words[1:], starts[1:]):
                body += f" <{timestamp(s)}>{_escape(w)}"
            lines.append(body)
        else:
            lines.append(" ".join(_escape(w) for w in words))
        lines.append("")
        last = end
    if len(lines) == 2:
        raise ValueError("No narration to export")
    return "\n".join(lines)
