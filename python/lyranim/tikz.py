"""Import declarative TikZ through the matching Lyranim engine.

The compiler runs in the npm CLI. It consumes a string on stdin, never a
filename or TeX process. Pass cli=["node", "/path/to/scripts/cli.mjs"]
for an explicitly built local engine. All other options are TikzOptions.
"""

from __future__ import annotations

import json

from ._engine import run_cli
from .export import to_tikz
from .scene import Scene
from .validate import validate_tape

__all__ = ["compile_tikz", "from_tikz", "to_tikz"]


def _import(source: str, cli, options: dict, geometry: bool) -> dict:
    if not isinstance(source, str):
        raise TypeError("Expected TikZ source text")
    args = ["from-tikz", "-", "--options", json.dumps(options, allow_nan=False)]
    if geometry:
        args.append("--geometry")
    return json.loads(run_cli(cli, source, args))


def compile_tikz(source: str, *, cli="lyranim", **options) -> dict:
    """Return primitives, named coordinates (cm), origin and scale."""
    return _import(source, cli, options, True)


def from_tikz(source: str, *, cli="lyranim", **options) -> Scene:
    """Create an editable Scene with source spans, controls and timing."""
    return Scene.from_tape(validate_tape(_import(source, cli, options, False)))
