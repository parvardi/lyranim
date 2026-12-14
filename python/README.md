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
| Groups | `VGroup` / `Group` with `arrange`, indexing and slicing |
| Plots | `Axes` / `NumberPlane` / `NumberLine` with `plot`, `c2p`, `get_axis_labels`, `get_area`, `get_riemann_rectangles`, `add_coordinates`; `ParametricFunction`, `FunctionGraph` |
| Animations | `Create`, `Write`, `FadeIn`, `FadeOut`, `Indicate`, `Transform`, `ReplacementTransform`, `TransformMatchingTex`, `TransformFromCopy`, `MoveAlongPath`, `Rotate`, `ApplyMatrix`, `LaggedStart`, `AnimationGroup`, `Succession`, `.animate` chains (`shift`, `move_to`, `next_to`, `to_edge`, `scale`, `rotate`, `apply_matrix`, ...), `run_time`, `rate_func`, `lag_ratio`, `path_arc` |
| Live values | `ValueTracker` with `.animate.set_value` / `increment_value` and `always_redraw(lambda: ...)`. Redraws are sampled into keyframes at 24 fps (at most 480 frames) over the interval in which their inputs change. |
| Camera | `MovingCameraScene` `self.camera.frame.animate.scale(...).move_to(...)`, `save_state` / `Restore`, which become block camera `focus` entries |
| Control flow | `for` loops over `range` or lists, `if`, comprehensions, f-strings, helper methods and functions, numpy/math functions |

**Diagnostics.** Each diagnostic gives a line, a column, a stable code (`E-updater`, `E-submobject`, `W-style-animation`, `W-collision`, ...) and, where possible, a hint. Errors mark statements that were skipped. Warnings mark approximations: Lyranim cannot animate color or font size, so `.animate.set_color` keeps the original color. Lyranim has no fade-in effect, so `FadeIn` draws the object in. `W-collision` flags text and math whose estimated boxes overlap while both are visible. Extents are estimated from glyph counts, so the browser audit (`npm run audit`) is authoritative. `translate(..., strict=True)` and `from_manim` raise on any error. Item ids follow your variable names, and `metadata.manim.lines` maps each id to its source line.

**Not translated, with alternatives:** `ThreeDScene` (use `models.mesh`, `models.sphere` or `models.ode`), updaters (use `always_redraw` with a `ValueTracker`), indexing into `MathTex` parts (use `{{ }}` groups and `TransformMatchingTex`), `random` (use fixed values), and per-term colors (use separate objects).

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
