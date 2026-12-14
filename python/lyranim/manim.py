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

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Optional, Union

from ._manim import MAX_BYTES, format_diagnostic
from ._manim import translate as _translate
from .scene import Scene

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
    source: Union[str, Path], scene: Optional[str] = None, *, strict: bool = False, filename: Optional[str] = None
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
        raise ValueError(f"Unsupported ManimCE input ({len(out.errors)} error(s)):\n" + out.report(include_info=False))
    return out
