# Lyranim for Python

Write a mathematical animation as data in Python. Lyranim shows it as selectable KaTeX math in JupyterLab, Notebook 7, Google Colab, VS Code notebooks, Marimo and Quarto. You can export the same scene to standalone HTML, a TikZ/LaTeX document, a WebVTT narration track, a `.lyranim.ts` module or a Web Studio permalink.

```sh
pip install lyranim          # from PyPI, once published
pip install ./python         # from a checkout of the repository
```

The package is pure Python and needs only the standard library (Python 3.9+). Rendering happens in the browser through the Lyranim player, so the package ships no binaries, fonts or JavaScript.

```python
from lyranim import Scene

lesson = (Scene("Factorization")
          .tex("x^2-1=0", name="eq", color="cyan")
          .narrate("Factor the difference of squares.", cue="factor")
          .wait(0.5)
          .match("eq", "(x-1)(x+1)=0", duration=2, path_arc=1)
          .wait(1))
lesson            # the last expression renders the player in a notebook cell
```

## Conventions

- **Coordinates:** logical CSS pixels on a 960 × 540 screen, with y increasing downward. Model specs use mathematical units, with `scale` pixels per unit and y increasing upward.
- **Time and angles:** time is in seconds. Each drawing call starts at the current time and advances the clock by its `duration`. A `duration` of zero places the item instantly. Angles (`path_arc`, cameras) are in radians.
- **Names:** item names are local to the current `block(...)`. Give an item a `name` if a later call such as `match`, `move`, `along`, `morph`, `cancel`, `fade`, `indicate`, `connect` or `link` needs to refer to it.

## What you can build

| Area | API |
| --- | --- |
| Math and text | `tex`, `text`, `label`, `match` (TransformMatchingTex with `path_arc`, `unmatched`, `substitutions`), `cancel` |
| Geometry | `dot` (with `draggable=True`), `line`, `arrow`, `path`, `polygon`, `circle`, `connect` (edges docked to items), `link`, `draggable_polygon` |
| Motion and camera | `move`, `along`, `morph` (path counts may change), `fade`, `indicate`, `focus` (block camera), `ease=` with any named easing or Bézier ordinates |
| Interactivity | `slider(...)` (the tape counterpart of TikZ `% @slider`), `model(..., slider=)`, `redraw` and `animate_value` (keyframed `always_redraw` that can be scrubbed by a slider) |
| Proofs | `ProofGoalCard`, `CalcChainBoard`, `CaseSplitTree`, `InductionTree`, `lean_anchor` (Lean line spans in UTF-16 offsets, as the browser counts them) |
| Narration | `narrate(text, cue=..., words=[...])`, `to_webvtt()`, `parse_webvtt`, `word_offsets`. Cues use the `@cue(name)` syntax that the player reads. |
| 3D and non-Euclidean | `models.sphere` (spherical triangles, polar triangles, lunes), `models.honeycomb` (hyperbolic {p,q}), `models.stereographic`, `models.tusi`, `models.mesh` / `models.surface` (depth-sorted 3D occlusion) |
| Science | `models.ode` (RK45 in the browser, with a draggable seed), `models.phase_portrait`, `science.rk45` (Dormand–Prince), `models.crystal` / `science.cubic_perovskite`, `models.linear` (2×2 matrices), `models.phasors` (Dirichlet series), `models.conformal`, `models.sums`, `models.fourier`, `plot.Axes` |
| Export | `to_studio_url()`, `to_tikz()`, `to_html_document()`, `to_typescript()`, `save`, `save_html`, `save_tikz`, `save_webvtt`, `validate()` |

```python
from lyranim import Scene, models, science, ProofGoalCard

orbit = science.rk45(science.lorenz, [1, 1, 1], 30)    # the same Dormand–Prince pair as the browser
print(orbit.accepted, orbit.states[-1])
scene = (Scene("Lorenz")
         .slider("progress", 0, 1, value=1)
         .model(models.ode("lorenz", [1, 1, 1], 30, handle="seed"), scale=9, duration=8,
                slider="progress")
         .block("proof", "A short proof")
         .add(ProofGoalCard([
             dict(at=8.5, tactic="intro n", goal=r"n + 0 = n"),
             dict(at=9.5, tactic="simp", goal=None),
         ])))
print(scene.to_studio_url(time=4))     # https://parvardi.github.io/lyranim/#scene=...
scene.save_html("lorenz.html").save_tikz("lorenz.tex")
```

## Translate Manim Community scenes

```python
from pathlib import Path
from lyranim.manim import translate

result = translate(Path("scene.py"), scene="TangentTracker")
print(result.report())        # scene.py:12:9: error E-updater: ... hint: use always_redraw
result.scene                  # a lyranim.Scene; display, edit or export it
```

The reader parses the file with Python's `ast` module and interprets a bounded, side-effect-free subset of Python. It never imports or runs the file. Top-level code outside the selected `Scene` class is not executed, but literal module constants are evaluated. Every evaluation step counts against a budget, and loops, recursion, integers and strings have caps, so hostile input stops with a diagnostic.

**What translates:**

| Area | Supported |
| --- | --- |
| Math and text | `MathTex`, `Tex` (text mode is wrapped for KaTeX), `Text`, `Title`, `DecimalNumber`, `Integer` |
| Shapes | `Dot`, `Circle`, `Square`, `Rectangle`, `Triangle`, `RegularPolygon`, `Polygon`, `Line`, `DashedLine`, `Arrow`, `DoubleArrow`, `Vector`, `Arc`, `Ellipse`, `Elbow`, `Angle`, `RightAngle`, `SurroundingRectangle`, `Brace`, `Cross` |
| Regions | `Union`, `Intersection`, `Difference` and `Exclusion` on closed polygonal contours |
| Teaching | `BraceBetweenPoints`, `BarChart` and `Code(code_string=...)` with `Indicate(code.code_lines[i])` |
| Groups | `VGroup` / `Group` with `arrange`, indexing and slicing |
| Plots | `Axes` / `NumberPlane` / `NumberLine` with `plot`, `c2p`, `get_axis_labels`, `get_area`, `get_riemann_rectangles`, `add_coordinates`; `ParametricFunction`, `FunctionGraph` |
| Animations | `Create`, `Write`, `FadeIn`, `FadeOut`, `Indicate`, `Transform`, `ReplacementTransform`, `TransformMatchingTex`, `TransformFromCopy`, `MoveAlongPath`, `Rotate`, `ApplyMatrix`, `LaggedStart`, `AnimationGroup`, `Succession`, `.animate` chains (`shift`, `move_to`, `next_to`, `to_edge`, `scale`, `rotate`, `apply_matrix`, ...), `run_time`, `rate_func`, `lag_ratio`, `path_arc` |
| Live values | `ValueTracker` with `.animate.set_value` / `increment_value` and `always_redraw(lambda: ...)`. Redraws are sampled into keyframes at 24 fps (at most 480 intervals) over the interval in which their inputs change. |
| Camera | `MovingCameraScene` `self.camera.frame.animate.scale(...).move_to(...)`, `save_state` / `Restore`, which become block camera `focus` entries |
| Loupes and matrices | `ZoomedScene` with `activate_zooming` and frame tracks, `LinearTransformationScene` with `add_vector` and `apply_matrix` |
| Updaters | A single-argument lambda may set an absolute position or value, or replace the drawing with `become`. The translator samples tracker changes into inert frames. |
| Control flow | `for` loops over `range` or lists, `if`, comprehensions, f-strings, helper methods and functions, numpy/math functions |

**Diagnostics.** Each diagnostic gives a line, a column, a stable code (`E-updater`, `E-submobject`, `W-style-animation`, `W-collision`, ...) and, where possible, a hint. Errors mark statements that were skipped. Warnings mark approximations: Lyranim cannot animate color or font size, so `.animate.set_color` keeps the original color. Lyranim has no fade-in effect, so `FadeIn` draws the object in. `W-collision` flags text and math whose estimated boxes overlap while both are visible. Extents are estimated from glyph counts, so the browser audit (`npm run audit`) is authoritative. `translate(..., strict=True)` and `from_manim` raise on any error. Item ids follow your variable names, and `metadata.manim.lines` maps each id to its source line.

**Not translated, with alternatives:** `ThreeDScene` (use `models.mesh`, `models.sphere` or `models.ode`), time-delta updaters (use an absolute position from a `ValueTracker`), indexing into `MathTex` parts (use `{{ }}` groups and `TransformMatchingTex`), `random` (use fixed values), and per-term colors (use separate objects).

## Command line

```sh
python3 -m lyranim convert-manim scene.py --scene Intro -o out/
# writes out/scene.json, out/scene.lyranim.ts, out/scene.html, out/scene.tex
# prints https://parvardi.github.io/lyranim/#scene=...
python3 -m lyranim validate out/scene.json
python3 -m lyranim tikz out/scene.json --time 2.5 -o frame.tex
python3 -m lyranim html out/scene.json --mode classroom -o lesson.html
python3 -m lyranim studio-url out/scene.json --time 1
python3 -m lyranim vtt out/scene.json -o narration.vtt
```

`pip install lyranim` also installs this command as `lyranim-py`, which leaves `lyranim` to the npm CLI. `convert-manim` exits with 0 on a clean translation, 2 when it skipped statements (it still writes the output) and 1 when nothing could be translated. With `--strict`, it writes nothing if any statement fails.

## Notebook display

`Scene` implements `_repr_html_`, `_repr_mimebundle_` (HTML, plain text and `application/vnd.lyranim.tape.v1+json`) and Marimo's `_mime_`. The player runs in an `<iframe sandbox="allow-scripts allow-downloads">` without same-origin access, so it cannot read the notebook, its cookies or its kernel. The notebook front end must allow scripts in sandboxed frames.

By default the cell loads the [hosted autoloader](https://parvardi.github.io/lyranim/lyranim-autoload.global.js). For offline use, download that file and pass a trusted local path. The script is then inlined:

```python
from pathlib import Path
from IPython.display import HTML
HTML(scene.html(script=Path("lyranim-autoload.global.js"), mode="classroom", height=640))
```

## Data boundary and verification

- **Data, not code:** Python callables such as `surface`, `phase_portrait`, `animate_value`, `Axes.graph` and `rk45` run on your machine. Only the numbers they produce go into the tape. A tape never contains code.
- **Offline validation:** `lyranim.validate_tape` ports the browser's `parseTape` check for check. The test suite pins that port against frozen TypeScript verdicts on 161 valid and mutated tapes, compares proof builders, WebVTT parsing and RK45 orbits with TypeScript output, and decodes Python permalinks with the TypeScript decoder.
- **What only the browser checks:** the browser still validates every tape it mounts, along with KaTeX macros and the inner numerics of the signal, Markov, density, attention and tensor models.
- **Proof highlights:** TypeScript fills a proof `match` effect's `highlight` term ids from KaTeX tokens. Python has no KaTeX, so it omits them unless you pass `highlight_ids`. The rewrite still animates, but the changed terms are not emphasized.
- **TikZ export:** `to_tikz` renders primitives at a chosen time. Model items, such as 3D scenes and phase portraits, become `%` comments. For a measured, model-complete frame, run `lyranim to-tikz scene.json` from the npm package.

## Stage a proof and extract a poster

```python
from lyranim import Scene, TheoremStage, render_poster_svg

claim = TheoremStage(badge="INEQUALITY  /  01", title="A square gives the bound",
                     givens=[r"a,b\in\mathbb{R}"], goal=r"(a+b)^2\ge 4ab",
                     pin_at=2.25, qed_seal={"at": 7.4})
proof = (Scene("A square gives the bound").add(claim)
         .calc_chain("(a+b)^2", [
             dict(at=4.5, relation="=", tex="(a-b)^2+4ab", by="Expand"),
             dict(at=6, relation="≥", tex="4ab", by="Square ≥ 0", bound=True),
         ], start=3.4, at=(90,165), size=32, width=780, line_height=100)
         .wait(1))
card = render_poster_svg(proof.to_dict(), theme="warm-monograph")
```

`ProblemStatement` is an alias. `scene.theorem_stage(...)` and `scene.problem_statement(...)` add the same primitives. Times are absolute seconds. Reserve the first 96 pixels once the goal has moved. Strings in the givens, definitions, hypothesis and goal are TeX. Use `{"text": "…"}` for prose. See [notebook 09](../examples/notebooks/09-lean-calc-chain.ipynb) for source-linked steps. The QED label marks a supplied conclusion.

`scene.render_poster_svg()` and `lyranim-py poster scene.json -o card.svg` use the standard library for common inline TeX, paths, dots, redraws and the new constructive models. Widths and math glyphs are estimated. For the exact TypeScript SVG, including advanced KaTeX, morphs, macros, term arrows, fields, other live models or ink, pass `cli="lyranim"` or `--cli lyranim` with the matching npm CLI installed. Neither poster path needs a browser. `scene.audit(both_themes=True, all_sliders=True)` and `lyranim-py audit scene.json --both-themes` use the shared CLI and Chromium. Findings carry timestamps and the affected slider position.

```python
from lyranim import Scene, models

cyclic = (Scene("Drag A").slider("u")
          .model(models.olympiad("cyclic", handle="A"), slider="u", scale=175))
band = Scene("Gap").model(models.inequality([(-1,0,1), (0,0,0), (1,0,1)]), scale=170)
divisors = Scene("Common divisors").model(models.lattice(12), scale=78)
```

`models.constructive_frame(spec, t, params=..., points=...)` expands a full model record into plain primitives. `lyranim.geometry` exposes `olympiad_triangle`, `euler_line`, `symmedian_point`, `radical_center`, `circle_inversion`, `olympiad_labels`, `cyclic_polygon` and `drag_vertex`. See the [model definitions and limits](../docs/CAPABILITIES.md#constructive-models).

## Import a TikZ construction

The optional bridge in `lyranim.tikz` calls the matching npm CLI with the source on standard input. The npm engine handles the [supported dialects](../docs/TIKZ.md) with a bounded parser. Neither a TeX process nor a browser is needed. Install the matching npm release on `PATH` or pass `cli=["node", "/path/to/lyranim/scripts/cli.mjs"]` after building the checkout.

```python
from lyranim import compile_tikz, from_tikz

source = r"""\begin{tikzpicture}
\tkzDefPoints{0/0/A,4/0/B,2/3/C}
\tkzDefTriangleCenter[centroid](A,B,C)\tkzGetPoint{G}
\tkzDrawPolygon(A,B,C)
\tkzDrawPoints(G)
\end{tikzpicture}"""
print(compile_tikz(source)["coordinates"]["G"])
scene = from_tikz(source, duration=4)
page = scene.to_tikz(4, cli="lyranim", theme="warm-monograph")
```

`lyranim-py from-tikz source.tex -o lesson.json` creates a tape. Add `--static` to disable handles and `--still` to disable construction effects. For exact engine output, `lyranim-py tikz lesson.json --cli lyranim -o frame.tex` uses its portable export path. Omitting `cli` on export keeps the existing standard-library renderer.

## Phone layouts, movable traces and algorithm steps

`solve_configuration` takes a frame with measured label sizes, optional ink segments and fixed boxes. Its default minimum label height is 12 CSS pixels at a display width of 320. The result includes transformed anchors and segments, upright boxes and any remaining `violations`. Check the rendered result with the browser audit. `cvd_contrast` returns simulated text contrast ratios for deuteranopia and protanopia.

```python
from lyranim import (
    Scene, DPTable, TreeStepDiff, diff_tree, Locus, InvariantMeter,
    cvd_contrast, solve_configuration, render_poster_svg,
)

fit = solve_configuration({
    "labels": [{"anchor": [180, 190], "w": 24, "h": 30},
               {"anchor": [420, 270], "w": 24, "h": 30}],
    "ink": [{"a": [180, 190], "b": [420, 270], "radius": 1.5}],
}, viewport=320, min_height=12)
assert not fit["violations"]
assert min(cvd_contrast("#FFCA73", "#070B14").values()) > 4.5

trace = Locus([(-1, 0), (0, 1), (1, 0)], label="P",
              meter={"target": 1, "tolerance": 0.1}, duration=8)
card = render_poster_svg(trace, time=2)
readout = InvariantMeter(0.7071, target=1, tolerance=0.1)
assert readout["color"] == "coral"

paths = Scene().add(DPTable([
    [[1, 1], [1, None]],
    [[1, 1], [1, 2]],
], interval=1.25))
before = [{"id": "2", "at": [480, 170]}]
after = before + [{"id": "3", "parent": "2", "at": [630, 330]}]
assert diff_tree(before, after)["added"] == ["3"]
branch = Scene().add(TreeStepDiff([before, after], interval=1.5))
```

`Locus` returns a complete tape with a slider. `lyranim.models.locus` returns just the model for `Scene.model`. Without `meter["values"]` the readout is the current distance from the origin, measured on the interpolated segment. Provide one scalar per vertex to interpolate other measurements. The comparison uses the unrounded value. The display rounds to four decimal places.

`DPTable` and `TreeStepDiff` produce discrete redraw tracks. A snapshot lasts `interval` seconds. Table entries can be numbers, TeX or `None`. The table keeps its shape and the tree uses stable IDs. The same functions are available from `lyranim.discrete`. See [the v1 input forms](../docs/API.md#snapshot-edits) for editable JSON.
