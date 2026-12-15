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
| `ValueTracker` + `always_redraw` | `redraw` keyframes, 24 fps, at most 480 frames |
| `MovingCameraScene` frame animations | block `focus` |
| `LaggedStart`, `AnimationGroup`, `Succession` | staggered start times |
| variable names | item `id`s; `metadata.manim.lines` maps ids to source lines |

## Diagnostic codes

| Code | Meaning | What to do |
| --- | --- | --- |
| `E-updater` | `add_updater` runs code every frame | use `always_redraw(lambda: ...)` with a `ValueTracker` |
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

`npx lyranim from-manim scene.py` runs the same translator (stored as `dist/manim.py.br` and expanded into a temporary directory) in strict mode and validates the result with the TypeScript `parseTape`.
