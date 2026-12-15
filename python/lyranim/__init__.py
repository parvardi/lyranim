"""Lyranim for Python: author interactive mathematical animations as inert data.

Build a v1 tape with :class:`Scene`, display it in Jupyter, Colab, VS Code,
Marimo or Quarto, export it to TikZ, HTML, WebVTT or a Web Studio permalink,
and translate literal Manim Community scenes with :func:`from_manim`. The
package has no dependencies and never executes the code it translates.
"""

from . import geometry, manim, models, plot, proof, science, discrete, layout
from .discrete import DPTable, TreeStepDiff, diff_tree
from .layout import cvd_contrast, solve_configuration
from .models import InvariantMeter, Locus
from .export import standalone_html, to_tikz, typescript_module
from .narration import parse_webvtt, to_webvtt, word_offsets
from .manim import (
    MovingCameraScene,
    ZoomedScene,
    LinearTransformationScene,
    ValueTracker,
    DecimalNumber,
    always_redraw,
    add_updater,
    Union,
    Intersection,
    Difference,
    Exclusion,
    BraceBetweenPoints,
    BarChart,
    Code,
)
from .plot import Axes
from .poster import audit, render_poster_svg, renderPosterSvg
from .proof import (
    CalcChainBoard,
    CaseSplitTree,
    InductionTree,
    ProblemStatement,
    ProofGoalCard,
    TheoremStage,
    lean_anchor,
)
from .scene import Scene, from_manim
from .share import decode_scene, encode_scene, studio_url
from .tikz import compile_tikz, from_tikz
from .validate import TapeError, is_valid_tape, validate_tape

__version__ = "2.3.0"
__all__ = [
    "discrete",
    "layout",
    "DPTable",
    "TreeStepDiff",
    "diff_tree",
    "cvd_contrast",
    "solve_configuration",
    "InvariantMeter",
    "Locus",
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
    "Axes",
    "audit",
    "render_poster_svg",
    "renderPosterSvg",
    "CalcChainBoard",
    "CaseSplitTree",
    "InductionTree",
    "ProofGoalCard",
    "TheoremStage",
    "ProblemStatement",
    "Scene",
    "TapeError",
    "decode_scene",
    "encode_scene",
    "compile_tikz",
    "from_tikz",
    "from_manim",
    "geometry",
    "is_valid_tape",
    "lean_anchor",
    "manim",
    "models",
    "parse_webvtt",
    "plot",
    "proof",
    "science",
    "standalone_html",
    "studio_url",
    "to_tikz",
    "to_webvtt",
    "typescript_module",
    "validate_tape",
    "word_offsets",
]
