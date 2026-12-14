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
