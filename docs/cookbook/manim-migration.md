# Migrating from Manim Community

```sh
python3 -m lyranim convert-manim scene.py --scene Intro -o out/
```

This writes `out/scene.json`, `out/scene.lyranim.ts` (checked by `parseTape` on import), a standalone `out/scene.html` and the last frame as `out/scene.tex`. It also prints a Web Studio permalink. The exit code is 0 for a clean translation, 2 if statements were skipped (the output is still written) and 1 if nothing could be translated. With `--strict` it writes nothing if any statement fails.

```python
from lyranim.manim import translate

source = """
from manim import *

class Intro(Scene):
    def construct(self):
        eq = MathTex("{{a}} + {{b}}")
        self.play(Write(eq))
        self.play(TransformMatchingTex(eq, MathTex("{{b}} + {{a}}")))
        t = ValueTracker(0)
        dot = always_redraw(lambda: Dot(RIGHT * t.get_value(), color=RED))
        self.add(dot)
        self.play(t.animate.set_value(3), run_time=2)
"""
result = translate(source, filename="intro.py")
print(result.report())
assert result.ok
tape = result.scene.to_dict()
```

## How it stays safe

The source is parsed with `ast`. It is never imported, `exec`'d or `eval`'d. A small interpreter evaluates only the supported subset. It has a budget of 2,000,000 steps, and builtins charge the length of what they build. It also enforces these limits:

| Limit | Value |
| --- | --- |
| Loop iterations | 10,000 |
| Call depth | 64 |
| Integer size | 2^1024 |
| Sequence and string length | 100,000 elements, 200,000 characters |

`str()`, comparisons and sorting refuse nested data before doing any work. Code outside the Scene class never runs. `python/tests/test_security.py` covers `__import__`, `open`, dunder access, power towers, recursion, string bombs and shared-reference blowups.

## Mapping

| Manim | Lyranim |
| --- | --- |
| 14.2 × 8 unit frame, y up | 960 × 540 px, y down: 67.5 px per unit |
| `font_size=48` | `size` 40 px |
| `Create`, `Write`, `FadeIn` | `create` / `write` effects (draw-on; Lyranim has no fade-in) |
| `FadeOut`, `Uncreate`, `self.remove` | `fade` |
| `Indicate`, `Circumscribe`, `Flash` | `indicate` |
| `TransformMatchingTex`, `Transform` on math | `match` (plus `move` if the position changes) |
| `Transform` on shapes, `.animate.rotate/scale/apply_matrix` on paths | `morph` |
| `.animate.shift/move_to/next_to` on text and dots, `MoveAlongPath` | `move`, `along` |
| `ValueTracker` + `always_redraw` | `redraw` keyframes, 24 fps, at most 480 intervals plus the initial frame |
| `MovingCameraScene` frame animations | block `focus` |
| `ZoomedScene` | One circular loupe with an independent centre and zoom track |
| `LinearTransformationScene` | Vertex-by-vertex affine interpolation of a linear map |
| `BraceBetweenPoints`, `BarChart`, `Code` | Oblique brace, signed bars and selectable monospace lines |
| `Union`, `Intersection`, `Difference`, `Exclusion` | Planar polygon boundaries with oriented holes |
| `LaggedStart`, `AnimationGroup`, `Succession` | staggered start times |
| variable names | item `id`s; `metadata.manim.lines` maps ids to source lines |

## Diagnostic codes

| Code | Meaning | What to do |
| --- | --- | --- |
| `E-updater` | A callback uses elapsed frame time, effects on external objects or an unsupported update | compute an absolute state from a `ValueTracker` |
| `E-submobject` | `eq[0]` indexes into a formula | split terms with `{{ }}` and use `TransformMatchingTex`, or use separate `MathTex` objects |
| `E-undefined-name` | an unknown name (for example `random`) | use fixed values |
| `E-skipped-dependency` | a name whose definition failed earlier | fix the first error |
| `E-unsupported-call` | a class or method outside the subset | see the hint |
| `E-3d` | `ThreeDScene` | rebuild with `models.mesh`, `models.sphere` or `models.ode` |
| `E-budget` / `E-depth` | a resource limit | reduce loop sizes or sampling |
| `W-style-animation` | `.animate.set_color`, a transform target colour | set colours before showing an object, or cross-fade to a recoloured copy |
| `W-size-animation` | scaling text or dots on screen | `Transform` into a resized copy |
| `W-collision` | estimated overlap of visible text or math | reposition it; `npm run audit` is authoritative |
| `I-fadein`, `I-crossfade`, ... | notes about an approximation | none required |

Text extents are estimated from glyph counts, so positions from `next_to` and `arrange`, and collision warnings, can be off by about 20%. Inspect the result in Web Studio and run the browser audit.

## The npm CLI

`npx lyranim from-manim scene.py` runs the same translator (stored as `dist/manim.py.bin` and expanded into a temporary directory) in strict mode and validates the result with the TypeScript `parseTape`.

## Scenes and live objects

Open [the moving loupe](../../examples/manim-lens.py) with the CLI, or pass its contents to `from_manim`. The reader accepts a single-argument lambda that sets a value, colour, opacity or an absolute position, calls `next_to`, or replaces the sampled geometry via `become`. Each frame starts from an isolated copy. Delta-time accumulation, mutation of captured objects and renderer access produce diagnostics. A tracker read or position query supplies the animation interval. A paused dependency stays put.

```py
from lyranim import from_manim

scene = from_manim("""
from manim import *
class Readout(Scene):
    def construct(self):
        v = ValueTracker(0)
        n = DecimalNumber(0, num_decimal_places=1)
        n.add_updater(lambda m: m.set_value(v.get_value()))
        self.add(n)
        self.play(v.animate.set_value(2), run_time=2)
""")
scene.validate()
```

Use the native builders for direct pixel control. The same `LinearTransformationScene` in Python has `apply_matrix` and `to_dict`. At the midpoint of a horizontal reflection, the vertices all have x-coordinate 480. The animation preserves input order even when the intermediate map has rank one.

```ts
import { path, renderPosterSvg } from "lyranim"
import { LinearTransformationScene } from "lyranim/manim"

const triangle = path([[370, 360], [590, 360], [430, 140]], {
  color: "cyan", closed: true, fill: "cyan", fillOpacity: 0.2,
})
const tape = new LinearTransformationScene("Reflection")
  .add(triangle)
  .applyMatrix([[-1, 0], [0, 1]], 2)
  .wait(1)
  .toTape()
const svg = renderPosterSvg(tape, { time: 1.75 })
```

`ZoomedScene.activateZooming` takes a source `center`, a destination `at`, a lens `radius` and a magnification `zoom`. A block holds one circular inset. Its track follows animated or dragged vector geometry. Labels remain selectable in their original position. Filled shapes clip against a 151-sided rim and strokes terminate in round caps. The inset and the main `focus` camera can move independently. In imported Manim code, place `self.zoomed_display` before activation. A request for an animated entrance emits a note and opens the inset immediately.

Use `Union`, `Intersection`, `Difference` and `Exclusion` on simple closed polygonal regions. Inputs may be point arrays, paths, or a previous operation’s contours. Disjoint components and holes use alternating parity. Curves use their supplied polyline approximation. Edges shorter than 10⁻⁸ px are discarded and intersection endpoints snap to a 10⁻⁷ px grid. Keep distinct features farther apart than this and keep the combined input below 2,048 edges. Highly intersecting arrangements have a separate work limit. A hole gets an oppositely wound fill contour with doubled, unstroked bridges and independent outlines.

[The signed mean](../../examples/manim-measurements.mjs) combines `BraceBetweenPoints`, `BarChart` and `Code`. A line focus uses a one-based `line`, a `start` time and a `duration` in seconds. Imported `Indicate(code.code_lines[1])` follows Python indexing and focuses the second line. The reader accepts only literal code text via `code_string=` or `code=`. It never opens a path supplied by a scene.
