# Capability manifest

`lyranim/capabilities` describes what this engine build can do. Hosts such as Lyran.AI read it to decide which primitives, widgets, TikZ features and tools to offer, without importing the runtime.

```ts
import { LYRANIM_CAPABILITIES, capabilityExports } from "lyranim/capabilities"

const caps = LYRANIM_CAPABILITIES
if (caps.schemaVersion !== 1) throw Error("Unsupported Lyranim manifest")
const tikz = caps.tikzSupport.libraries.includes("calc")
const tools = caps.mcpToolSchemas.map((tool) => tool.name)
const geometry: string[] = capabilityExports()["lyranim/geometry"] ?? []
console.log(caps.engineVersion, tikz, tools, geometry.length)
```

The same object is available as plain JSON at `lyranim/capabilities.json` (`dist/capabilities.json`). The ESM facade imports that JSON with an import attribute and has no runtime package dependency.

## Fields

| Field | Meaning |
| --- | --- |
| `schemaVersion` | `1`. A breaking change to the manifest shape increments it. |
| `engineVersion` | The package version that produced the manifest. |
| `permalinkCodecVersion`, `permalinkCodec` | `#scene=` fragments are deflate-compressed UTF-8 JSON in base64url, at most 8 MiB inflated. |
| `primitives` | Tape item kinds, effects, authoring, player, element, TeX, layout, graphing, complex and discrete entries. |
| `proofWidgets`, `scienceWidgets`, `geometryModes` | Entries for the proof boards, science models and geometry families, including olympiad constructions. |
| `tikzSupport` | Import entries plus the commands, path operations, libraries, macros, directives and manuscript environments accepted by `fromTikz` and `upgrade-tex`. |
| `narrationFeatures` | `cue`, `% @cue(id)` and the narration helpers. |
| `utilities` | Vector math, easing and this manifest. |
| `linterRules` | The gates applied by `lyranim audit` and `upgrade-tex`. |
| `studioTemplates` | The Studio starter, 36 studies and standalone templates. A `source` string contains a complete program in the declared `lang`. Use `parseTape` for `tape` and `fromTikz` for `tikz`. |
| `mcpToolSchemas` | JSON Schema input fragments for tools that wrap `fromTikz`, `toTikzTex`, `extractFigures`, `encodeScene`, `decodeScene`, `parseTape`, `TheoremStage`, `ProblemStatement`, `renderPosterSvg`, `eulerLine` and constructive `model` inputs. |

Each entry has an `id`, its import `module`, the runtime `exports` that implement it, a `summary` and, where relevant, a `tape` link to an item kind, effect kind or model type.

## Completeness

`tests/capabilities.test.mjs` imports every public subpath and fails when:

- an export has no entry, or an entry names an export that does not exist,
- a tape item kind, effect kind or model type in the source has no linked entry,
- a constructor appears only under `utilities`,
- a linter rule, Studio template or permalink field disagrees with the audit, showcase or codec,
- a claimed TikZ command, operation, library or environment does not compile.

Add the entry in `src/capabilities/index.ts` in the same change as the export.

## Cards and quality gates

`renderPosterSvg(tape, options)` is available from `lyranim` and `lyranim/player`. It returns a 960 × 540 SVG string without a DOM, Node built-ins, network calls or script. The CLI accepts `lyranim poster lesson.json -o card.svg --theme obsidian-cinema --samples 20`. It also accepts a TikZ file or JSON on stdin via `-`.

- `samples` divides the complete duration into 1–120 uniform intervals (default 20), including both endpoints. `time` in seconds selects a single pose. `state` and `notes` use the frame API. The output records `data-time` and `data-issues`.
- A temporary drawing tip is checked for collisions without counting it as a mathematical point. Candidate scoring uses visible stroke length, points, fields, label and math area, theme contrast and a small preference after the first 15%. A clean visible frame outranks an obstructed one. Estimated clipping, collisions, partial wipes and active formula matches count against a frame. Equal scores favour the later time. Inspect nonzero issue counts when every candidate has a problem.
- The renderer uses the pinned KaTeX parser and lays out semantic glyphs as SVG text and rules. Generic fonts, estimated metrics, simplified term arrows and a representative legacy title/equation keep cards self-contained. Use the measured Chromium export for full typography, highlighting and a worksheet. SVG strings include untrusted **escaped text**. Serve them as images.

`lyranim audit lesson.json --both-themes --all-sliders --fps 24` checks event boundaries, midpoints, cues, block checkpoints and a 4 Hz baseline plus the requested frame rate. JSON includes per-rule counts and timed findings. Holds exactly at either time limit pass.

| Rule | Failure |
| --- | --- |
| `phone-320-legibility` | The measured cinema frame clips a label, path or ink, or a label overlaps text or a stroke, at 320 or 390 CSS px. Each slider visits every step and both ends at the block's final pose, one slider at a time. |
| `pacing-dead-air` | More than 2.5 seconds pass without a changed rendered frame, highlight or cue. Mark an intentional reading beat with an authored timeline cue. |
| `cognitive-density` | More than 20 simultaneous label equivalents or over 33% of stage area in label boxes. A box at most 64 × 40 counts as half. |
| `micro-flash` | A highlight or transient reveal is visible for less than 350 ms. A short entrance that stays visible can still be read. |
| `cvd-contrast` | Label or formula contrast falls below 4.5 after simulating deuteranopia or protanopia. The limit is 3 for items sized at least 24 logical pixels. |

`player.audit()` returns per-frame `cvdContrast` findings with `vision`, `label`, `ratio` and `limit`. The CLI includes the time, width and slider stop. Both report `minCvdContrast` by simulation. The check uses the same local field and polygon fills as the ordinary text contrast check and includes colored KaTeX spans. `cvdContrast(foreground, background)` accepts two `#rrggbb` strings. It transforms linear RGB with the full-severity [Machado, Oliveira and Fernandes model](https://doi.org/10.1109/TVCG.2009.113), clips the three channels, then compares relative luminance. See the [matrix constants](https://rdrr.io/cran/palettecore/src/R/cvd.R). This is a text simulation. Pair color-coded diagram changes with labels or shape cues.

These are sampling and layout checks. They cannot certify perception, prove a theorem, or cover arbitrary combinations of sliders and every drag trajectory. Crossing construction lines are valid geometry. A stroke through a visible label is a collision.

## Constructive models

Open `theorem` to see a statement move into the header while a three-step parity argument unfolds. For each `studioTemplates` entry with `source`, call `parseTape(source)` for a tape or `fromTikz(source)` for TikZ. The [snapshot forms](API.md#snapshot-edits) expand at this boundary. The `fit-labels`, `dp`, `tree-steps` and `locus` entries demonstrate layout, table edits, a tree rotation and a slider-linked meter. `titles` disambiguates individual exports such as `invertCircle` and `circleInversion`. The `lyranim_constructive_model` schema describes the input to `model`. Use a normalized parameter 0–1 controlled by `timing` or a `slider`. Model centres and scale are screen pixels. Coordinates inside the models use positive y up.

| Type | Data and interpretation |
| --- | --- |
| `olympiad` | `construction` selects `euler`, `symmedian`, `radical`, `inversion`, `cyclic` or `convex`. A named `handle` for the last two enables dragging A. Cyclic motion projects onto the allowed arc with a 0.28 radian gap. A turn reversal or degenerate convex drag is rejected. The measured label solver reserves dots and strokes. The Euler line is indeterminate when the circumcentre and orthocentre coincide. |
| `inequality` | Supply 2–4096 finite `[x, lower, upper]` samples in strictly increasing x order with lower ≤ upper. The shaded band uses piecewise-linear interpolation, so ordering persists between these knots. It makes no claim about an unsampled function. |
| `lattice` | Integer `modulus` from 2 through 120. The Hasse edges connect a divisor to its immediate divisors. The selected residue is `round((modulus - 1) u)`. Gold shows common divisors and the readout gives the gcd. |
| `locus` | Supply `points` as a chain of 2–4096 coordinates. Optional `label` names the handle. The optional `meter` requires `target`. Its `values` array, if supplied, must match the number of points. See [measurement and interpolation](API.md#locus-and-invariant-meter). |

## Optional TikZ compilers

The [dialect matrix](DIALECT_COVERAGE.md) links the installed PGF libraries and CTAN families to executable fixtures. The six [focused TikZ compilers](TIKZ.md#construction-packs-in-23) share `TikzOptions` and return `TikzDrawing`. Each has its own importable name and bundled Worker test.

## Manim authoring

The `manim:scenes`, `manim:redraw`, `manim:regions` and `manim:display` entries describe named exports of `lyranim/manim`. Use `new` for scenes and trackers. An authoring callback passed to `alwaysRedraw` or `addUpdater` runs while the author builds the scene. Only sampled primitives, timing and optional slider bindings enter the tape. Treat an imported Manim program as input to the [bounded AST reader](cookbook/manim-migration.md).

- `new MovingCameraScene(title)` supports `add(...items)`, `play(...animations)`, `saveState()`, `focus(center, zoom, duration?)`, `restore(duration?)`, `wait(seconds?)` and `toTape(options?)`.
- `ZoomedScene` adds `activateZooming({at, radius, center, zoom})` and `zoomTo(center, zoom, duration?)`. See the `inset` template for the equivalent `block.loupe` data.
- `LinearTransformationScene.applyMatrix([[a,b],[c,d]], duration?)` emits moves and vertex-preserving morphs. The `shear` template shows the `pointwise` flag. A pointwise morph requires one source contour and one target contour with equal vertex counts, including when an earlier morph changed the count.
