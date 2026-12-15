# Lyranim 2 API

The animation format remains `LyranimTapeV1`. Version 2 retains the v1 entry points and reads their data. New models and effects need a v2 player. Use the following guides for conventions, examples, tolerances and unsupported cases.

| Subject | Guide |
| --- | --- |
| Deflated scenes, timed cues and word offsets | [Web Studio](WEB_STUDIO.md) |
| Fences, notebook display and pure Python data | [Autoloader](EMBED.md) and [Python](../python/README.md) |
| Arc length, splines, path alignment, math transitions and temporal layout | [Motion](MOTION.md) |
| TikZ, commutative diagrams, PGFPlots and still-frame export | [Import and export](TIKZ.md) |
| Hidden lines, spheres, hyperbolic geometry and the Tusi couple | [Spatial geometry](SPATIAL.md) |
| ODEs, Fourier terms, PDEs, probability, molecules, crystals and tensors | [Science](SCIENCE.md) |
| Goal states, calculation chains, induction and scope | [Proofs](PROOF.md) |
| Source inspection, playback, timeline and live preview | [Studio](STUDIO.md) |
| Web Component, React, standalone files and video | [Embedding](EMBED.md) |
| Preserving Lyran.AI clips, source references and authored ink | [v6 adapter](BRIDGE.md) |

Press Command-K or Control-K in Studio to search the installed signatures. The npm package keeps short inline notes. Run `npm run compile` and open `dist/reference.txt` for the expanded declarations and comments. The [2.3 capabilities](CAPABILITIES.md) cover the statement and poster APIs, constructive models, accessibility checks and Studio examples. See [dialect coverage](DIALECT_COVERAGE.md) for the tested Manim and TikZ subsets.

The 2.1 additions are available at the root and through `lyranim/web` (fences and links), `lyranim/player` (narration), `lyranim/author` (named cues), `lyranim/tikz` (manuscripts) and `lyranim/adapters/lyran-ai-v6` (legacy word offsets). The optional `timeline` array on a v1 tape holds `{ id, time }` in seconds. The [v2.0.0 export inventory](../tests/v2-exports.json) records module contracts, including the legacy adapter paths.

## Data flow

A generator yields animation descriptions. `scene` assigns absolute times and clones each distinct object once per block. JSON authors can write the same [tape types](../src/tape.ts) directly. The player expands reactive models at the requested time, paints SVG, typesets HTML math, resolves measured boxes and draws dependencies. Scrubbing never integrates from the previous clock value.

The package contains ES modules and adjacent declarations. Import from `lyranim` or subject exports `/geometry`, `/graphing`, `/complex`, `/discrete`, `/spatial3d`, `/layout`, `/tex`, `/player`, `/morph`, `/science`, `/proof` and `/tikz`. Lower-level exports include `/math`, `/author`, `/tape`, `/models` and `/easing`. Import `showcase` for separate scene tapes or `classroomShowcase()` for one continuous class from `lyranim/showcase`.

## LyranimTapeV1

| Field | Contract |
| --- | --- |
| `version` | Literal number 1 |
| `title`, `duration` | Nonempty string and positive seconds |
| `blocks` | Ordered by `start`. Each has a unique `id`, logical `height`, `items` and optional `title`, `focus` and `lines` |
| `theme` | `obsidian-cinema` or `warm-monograph` |
| `sliders` | Objects with `name, min, max, step, value` and optional `label, blockId`. A model or baked track references the name |
| `strokes` | `{id, blockId, color, width, points: [{localX, localY}]}` in logical pixels |
| `source`, `metadata` | Optional provenance URL and JSON object. Keep personal data and credentials out of both |
| `cues` | Optional preserved v6 cues. Their field names retain milliseconds |

Use `parseTape` for v1 input, `adaptTape` for v1 or v6, `JSON.stringify` for writing and `await tapeBytes(tape)` for compressed size. Inputs should be plain JSON. TypeScript types express the full author contract. Runtime checks reject invalid geometry, timings and unknown item kinds. Restrict untrusted inputs at your application's admission boundary.

### Items and motion

- `path(points, {width, color, closed, fill, fillOpacity, dash, arrow, glow})` consumes screen-space points. Pass an array of four-point cubic Bézier segments for a smooth curve. `arrow` accepts `true` or `"both"`. Use `tip` for the arrowhead and `dock: {from,to,pad}` with endpoint IDs for measured padding. `ring(center,radius)` produces a closed path. `dotAt(at,{radius,draggable:true,id})` is a point handle. Use `dot` for the vector dot product.
- `tex(source, at?, options?)`, `text(value,at,options?)` and `label(anchor,source,options?)` create DOM labels. Controls include `size`, `color`, `align`, `tracking`, `family`, `gap` and `normal`. A label defaults to automatic placement. Text and equations default to fixed coordinates. Semantic paints are `ink, muted, paper, major, minor, cyan, amber, coral, emerald, violet`. Use six-digit hex for fixed colours. A pair such as `{dark: "#FFCA73", light: "#754107"}` selects a paint for each theme. Keep colours fixed on fields whose background never changes.
- `connect(from,to)` links two explicit math IDs in the same block. V6 term cues can cross blocks. `Cancel(eq,ids)` draws diagonal slashes and dims targets. `underbrace(body,caption)` returns LaTeX.
- `model(spec)` expands compact reactive recipes. See [the typed recipes](../src/models.ts) and [the gallery](../src/showcase/index.ts) for triangle handles, 3D meshes, integration sums, complex maps, linear warps, phasors and moving trails. Add `readout: [282,107]` to a `sums` model to display its actual cell count and the sum of the signed cell areas, rounded to five decimal places. Set `staged: true` on a `triangle` model for successive groups of side midpoints, altitude feet and midpoints to the orthocentre, followed by the nine-point circle. These cues span the model's timing interval in seconds. Set `rim: true` on a `walk` model for a contrasting border around a tracer on a busy grid. A `field` stores an array of hex-colour rows for an interpolated SVG field.
- `effects` are arrays of `{kind,start,duration,ease?}` with absolute seconds. Kinds are `write, create, indicate, fade, move, along, morph, match, cancel`. Movement adds `to`, path traversal uses `route`, contour morphs use `to` with a list of path geometries, matching adds `tex` and cancellation adds `ids`. Both movement and matching accept `pathArc` in radians with magnitude less than one turn.
- Rates are `linear, smooth, thereAndBack, rushInto, rushFrom, runningStart, wiggle, spring`. Use an array of Bézier ordinates in JSON or `bezier(...ordinates)` as a numerical rate function.

### Generator shorthand

`scene(title, function*(){...}, options?)` returns a tape. Yield `play(...animations)` for parallel actions, `Succession(...animations)` for consecutive actions or `LaggedStart(animations, ratio)` for a stagger. `AnimationGroup` is equivalent to `play`. `yield wait(seconds)` holds the view. `yield block(id,title,height)` starts the next classroom row. `yield focus(center,zoom,duration)` reframes cinema.

```ts
import * as L from "lyranim"

const n = new L.ValueTracker(3, "N")
const axes = new L.Axes({ range: [0, 1], step: 0.25 }, { range: [0, 1], step: 0.25 })
const tape = L.scene("Midpoint rule", function* () {
  yield L.play(...axes.grid().map(x => L.Create(x)))
  yield L.alwaysRedraw(n, 20, value =>
    L.riemann(x => x*x, [0,1], Math.round(value)).cells.map(cell =>
      L.path(cell.points.map(axes.point), {
        closed: true, color: "cyan", fill: "cyan", fillOpacity: 0.15
      })
    ), { steps: 17, duration: 5, ease: "linear" })
}, { sliders: [{ name: "N", min: 3, max: 20, step: 1, value: 3 }] })
```

`alwaysRedraw` samples the callback during authoring. Adjacent equal-topology polylines interpolate positions. Adjacent nonempty path lists with Bézier spans, changing point or component counts or a change of closure use optical morphing. Mixed primitive lists of different lengths step between samples. No function source is shipped in the tape. Use live built-in models for exact geometry on a pointer event.

## Mathematical coordinates

`XY` and `XYZ` are tuples. A plot window is `[xmin,xmax,ymin,ymax]`. `Axes.point` and `Axes.inverse` convert mathematical and screen coordinates. Screen y increases down. Positive mathematical y increases up. Use radians for curves and the camera. Call `Axes.grid(labels, subdivisions)` to space minor ticks. Ten subdivisions on a base-10 log axis put them at 2 through 9 in each decade.

| Layer | Constructors and conventions |
| --- | --- |
| Analysis | `plot`, `parametric` and `polar` return separate polylines. Set `bounds, tolerance, breaks, depth, budget`. `Axes.plot` measures error in pixels. `ticks` supports linear, log base 10, rational and pi units. `polarAxes` returns rings and labelled spokes |
| Implicit geometry | `implicit(f,bounds,n,level,"cubic")` uses Marching Squares and safeguarded Hermite interpolation. The default is linear. `region` clips triangle cells to the nonpositive region. `contours` returns grouped levels |
| Calculus | `areaBetween` closes a polygon and rejects sampled gaps. `riemann` has left, right, midpoint, trapezoid, lower and upper modes. Supply a range oracle returning `[inf,sup]` per cell for certified Darboux sums. Otherwise bounds are numerical and unresolved cells throw |
| Scientific fields | `vectorField` returns arrows, speeds and colours. `rk4` and `streamplot` use autonomous fields on pairs. `heatmap` accepts a scalar function and a palette |
| Complex plane | Pairs stand for real and imaginary parts. `ConformalGrid(f,domain,n).warp(alpha,{log:true})` uses the principal logarithm of the ratio. The default is additive homotopy. `expComplex, logComplex, mobius, square, reciprocal, domainColoring, phasors, phasorTrace, dirichletSum, zeta, criticalStrip, rootsOfUnity, farey, fordCircles` are independent functions |
| Plane geometry | `Point, Line, Ray, Segment, Circle, Arc, Polygon, perpendicularFoot, parallelThrough, lineIntersection, circleIntersections, circumcircle, incircle, excircle, ninePointCircle, orthocenter, centroid, circumcenter, incenter, radicalAxis, invertPoint, invertCircle, angleMarker, tickMarks, TracedPath`. Excircle is opposite the first vertex. Inversion through the pole produces a line for a circle passing through that pole |
| Other metrics | `diskGeodesic, halfPlaneGeodesic, hyperbolicPolygon, halfPlanePolygon, diskIsometry, halfPlaneIsometry, greatCircle, polarDual, sphericalExcess`. Use `ThreeDStage.spherePath` to split front/back paths and `sphericalTriangle` for arcs, projected shade and angle wedges |
| 3D | `ThreeDStage({phi,theta,gamma,focal,projection},center,zoom)` uses elevation, yaw, roll and focal distance. Projection is `orthographic` or `perspective`. Use `surface`, `heightField`, `tangentPlane`, `splitAtLevel`, `levelSlice`, `polyhedron`, `crystalLattice`, `torus` and `fluxLine`. `mesh` produces depth-sorted SVG-ready faces. `paint(ctx,faces)` paints the same order on canvas. `orbitCamera` interpolates camera parameters |
| Linear and discrete | `ApplyMatrix` takes row-major 2×2 or 3×3 arrays. `LinearTransformGrid` returns transformed basis, signed area or volume and real eigenvectors. `eigenvectors3` solves the centred cubic and uses a relative rank threshold of 1e-9. Nearly repeated eigenvalues require care. `linearGrid3D`, `NonlinearWarpGrid` and `nonlinearGrid3D` provide lattices. Use `layouts` for circular, tree, bipartite, layered DAG, planar and deterministic spring placements. Tutte placement expects a cyclic outer face of a 3-connected planar graph. `graphAnimation` accepts positions and `bfs, flow, path, tree, color` steps. `matrix` and `tensor` return KaTeX strings. Pass `commutativeDiagram` into `diagramItems` |
| Layout | `solve` ranks candidate normal directions and radii, then relaxes placements against siblings and fixed boxes. `collisions` and `intersects` test inflated segment geometry. Unsolved placements remain visible to the audit |

Constructions use IEEE-754 doubles. Degenerate objects may return no intersections or throw. The sampler has a finite probe budget, so specify known breaks. A finite Dirichlet sum is distinct from analytic continuation. The Euler-transformed eta approximation is useful away from singularities of the quotient. Check convergence for the chosen height.

## Fitting a construction to a phone

`solveConfiguration(frame, options?)` from `lyranim/layout` searches rotations and uniform scales of the original construction. Each `label` has an `anchor` and a measured box size `w, h` in stage pixels. Pass `ink` as line segments with stroke radii and `fixed` as reserved rectangles. All coordinates are on the 960 × 540 stage. Optional `center` moves the centroid of the anchors. Angles are radians. Set `preserve` on a free label to prefer its own position. An ordinary point label reserves a five-pixel dot.

```ts
import { barriers, solveConfiguration, type XY } from "lyranim"

const vertices: XY[] = [[95, 406], [426, 99], [539, 417]]
const fit = solveConfiguration({
  labels: vertices.map(anchor => ({ anchor, w: 22, h: 28 })),
  ink: barriers(vertices, 3, true),
  fixed: [{ x: 610, y: 80, w: 300, h: 380 }],
}, { viewport: 320, minHeight: 12 })

if (fit.violations.length) throw Error(fit.violations.join(", "))
const positions = fit.boxes.map(({ x, y, w, h }) => [x + w / 2, y + h / 2])
```

Use `fit.ink` and `fit.anchors` with the returned boxes. Set the type to fill the new box height when it has grown, then measure the actual rendering. The default 12 CSS pixel height at 320 px corresponds to 36 logical pixels. The solver keeps labels upright and adds one CSS pixel of clearance per side. It minimizes the number of residual violations before displacement and transform cost. The cost is quantized to one millionth for stable tie breaking. A bounded search can leave unresolved collisions. Check `violations` and run the browser audit. Indices after `label` address input labels. Indices after `clip` or `obstacle` address the ink followed by the reserved dots.

## Snapshot edits

`DPTable(tables, options?)` and `TreeStepDiff(trees, options?)` in `lyranim/discrete` generate `redraw` items with `discrete: true`. Times are seconds. Automatic playback holds each frame for `interval`, including the final frame. An optional `slider` names a zero-based integer control. `diffTree(before, after)` compares stable IDs and reports `added`, `removed`, `moved`, `reparented` and `updated` IDs. Only the root omits `parent`. The empty tree can mark the start or end of a sequence. Coordinates are explicit so a layout change remains distinguishable from a relabel.

```ts
import { DPTable, TreeStepDiff, type Tree } from "lyranim/discrete"

const table = DPTable([
  [[1, 1], [1, null]],
  [[1, 1], [1, 2]],
], { interval: 1.25 })

const root: Tree = [{ id: "2", at: [480, 170] }]
const branch = TreeStepDiff([
  root,
  [...root, { id: "3", at: [630, 330], parent: "2" }],
], { interval: 1.25 })
```

Each rectangular table cell is a number, a TeX string or `null`. An inset border marks changes, even when an entry was cleared. A second rim marks an edited tree node or the former parent of a deleted child. Provide enough space for the labels. Both constructors return plain v1 frames. The editable Studio input can also use `{"kind":"redraw","steps":{"tables":[[[1,null]],[[1,2]]],"interval":1.25}}`. Supply exactly one of `tables` and `trees` inside `steps`. Omit `frames`. `parseTape` expands this form without modifying the source. Save its result for consumers that read v1 frames directly.

## Locus and invariant meter

`Locus(options)` from `lyranim/models` returns a tape with a `u` slider. [Embed the same construction in HTML](EMBED.md#tracing-a-locus) or add a `type: "locus"` model to a block. The trace joins 2 to 4,096 finite samples by straight segments. Equal parameter intervals correspond to consecutive pairs, irrespective of length. Dragging projects onto the nearest segment. At a tie, the first such segment wins. A meter compares the current distance to the model origin with `target` unless `values` supplies one scalar per vertex for linear interpolation.

`InvariantMeter(value, { target, tolerance, at })` returns a math item. It compares the absolute difference using the original numbers and prints the measurement to four decimal places. The default tolerance is `0.000001`. The text shows `≤` or `>` in addition to the status color. A small displayed residual can hide a numerical discrepancy. A sampled readout is evidence about the displayed construction and cannot establish a mathematical invariant.

## Embedding and replay

`player(element, tape, {mode,theme,time,autoplay,controls,captions,notes})` returns a controller. Await `ready` for the first font layout. Use `play()`, `pause()`, `seek(seconds, snap?)`, `setMode`, `setTheme`, `setSlider(name,value)`, `audit()`, `append(block,newDuration)`, `exportPage(format)` and `destroy()`. `time`, `playing`, `state` and `notes` expose the clock and user input. Pass a previous `notes` snapshot to restore the user’s undoable annotations. Append uses absolute times. Supply a mutable tape if appending.

Cinema fits a 16:9 aperture. Classroom mounts nearby rows and keeps the 960 px page at native scale, including on narrow phones. The Pen tool records local coordinates. TeX and SVG exports return source strings. PDF opens browser print. The CLI worksheet command also renders a PDF headlessly. Standalone SVG math uses XHTML `foreignObject` and same-origin KaTeX font embedding. Use a browser for viewing. TeX regenerates TikZ and uses local LaTeX fonts, so exact line metrics can differ. Compile only trusted TeX.

## Rendering and auditing

Run `lyranim audit [tape.json] [--both-themes] [--fps 24] [--all-sliders]`. Without a file it checks the 36 studies. The default visits each block at nine fractions, additional timing boundaries and midpoints, and three samples per slider. It also checks authored math in nested redraw frames. Use `--fps` to add uniformly spaced times, and `--all-sliders` to visit every stepped value at the end of the relevant block. Values are swept one slider at a time. Exit status is nonzero for a failure. The CLI uses an upper bound of 45,000 bytes per gzipped tape.

From source, `npm run worksheets` builds a 36-page A4 landscape PDF plus 36 TeX and 36 SVG files in `output/pdf/`. The CLI `worksheet` command takes one tape and an output filename. The extension chooses the format.

## ManimCE import

Use `lyranim from-manim input.py --scene MyScene -o tape.json`. A single `Scene` subclass needs no selector. The Python 3.9+ AST reader recognizes assignments, numeric constants, literal vectors, basic vector arithmetic, named directions and colours, `MathTex, Tex, Text, Dot, Line, Arrow, Polygon, Circle, Square`, `.move_to`, `.shift`, `.set_color`, `self.add`, `self.play` and `self.wait`. Animation calls include `Write, Create, FadeIn, FadeOut, Indicate, TransformMatchingTex` and `.animate.move_to` or `.animate.shift`. One Manim unit maps to 67.5 logical pixels. The reader supports bounded loops, groups and tracker-driven sampling. See the [tested dialect catalogue](DIALECT_COVERAGE.md) and [camera, shape and updater examples](cookbook/manim-migration.md#scenes-and-live-objects). Callbacks that depend on frame deltas, external files or renderer state require porting. The importer never imports or runs the submitted Python module.

### Manim-style authoring

Use the `lyranim/manim` entry or Python’s `lyranim.manim`. These builders take logical pixel positions directly. A `LinearTransformationScene` uses y-up 2×2 matrices about the block centre. `ZoomedScene` expands a circular inset into portable path and dot primitives on each seek. A block may have one inset and an independent main camera. `MovingCameraScene` supports `add`, `play`, `focus`, `saveState`, `restore`, `wait` and `toTape`. Python uses `save_state` and `to_dict`.

## Package entries

Import by package name, for example `import { Point } from "lyranim/geometry"`. The root, the smaller entries and the CLI share a single implementation. The npm archive pairs the secondary ESM entries with matching TypeScript declarations (`.mjs` and `.d.mts`). An explicit entry remains for `lyranim/showcase`. Both `lyranim/dist/adapters/lyran-ai-v6` and the spelling with a final `.js` point to the original adapter location. In a source checkout, compiling also keeps the relative `dist/*/index.js` paths for local use.

## Check a v1 installation

To compare with the exact published package, run the following from a checkout of this repository.

```sh
npm run compile
mkdir -p output/v2
npm pack lyranim@1.0.0 --ignore-scripts --pack-destination output/v2
node scripts/check-v1.mjs
```

The check verifies npm's SHA-512 before importing any v1 module. It compares the names and JavaScript kinds at every public entry, compiles calls with the original parameter types under strict TypeScript, checks the old data types and instance members, parses the original example and gallery tapes and compares frame boxes after reverse seeks in both themes. The v2 player and stage add methods. A client with an exhaustive switch over every possible `Effect.kind` or `Model.type` should account for the new variants when it starts accepting v2 scenes. The check covers a v1 client calling v2. A player installed at v1 cannot render new v2 models.
