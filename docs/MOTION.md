# Motion in logical pixels

```ts
import { scene, path, dotAt, hobbySpline, play, Create, MoveAlongPath, MorphShape } from "lyranim"

const tape = scene("A common clock", function* () {
  const curve = path(hobbySpline([[140, 280], [320, 110], [580, 320], [760, 200]]),
    { color: "cyan" })
  const pen = dotAt(curve.points[0], { color: "amber", radius: 6 })
  const clock = { duration: 4, ease: "linear" } as const
  yield play(Create(curve, clock), MoveAlongPath(pen, curve, clock))
  yield MorphShape(curve, [[240, 360], [460, 110], [720, 360]], { duration: 2 })
})
```

Each cubic has four points, including both ends. `path` accepts ordinary point arrays and continuous chains of cubics. A tape carries both control points and tessellated geometry. Keep tape arrays immutable during playback. `new ArcLengthLUT(curve)` measures once. Its `parameterAt(s)` takes absolute distance, while `pointAt(f)`, `prefix(f)` and `constantSpeedDraw(curve, f)` use a fraction of the total length. Straight spans use Euclidean distance. Curved spans split at component velocity zeros and extrema, then use adaptive 12-point Gauss–Legendre quadrature with a local 2e−12 absolute/relative refinement threshold, bracketed Newton inversion and bisection near zero speed. Splitting first matters. On the test curve (576,768) (u − 0.004)² the first turn falls outside the nodes of both the initial panel and its two halves. Omitting this turn would lose 0.03072 px. This is floating-point integration. It does not certify an error bound for arbitrary input. The exact Bézier prefix and its glowing endpoint share the same split. Use separate paths at discontinuities. `drawBranches` budgets distance across finite branches without connecting them.

A partial stroke on a filled path in the SVG player and in TikZ uses two layers. The wash fades over the full silhouette, independently of the advancing boundary. This prevents an extra line from the pen tip to the start of the path. The player keeps a glowing outline and its fill on separate layers even at rest. Combining the two before blurring changes the brightness of a translucent edge.

The pen light on an advancing stroke eases in and out over the first and last 1/32 of the length. This taper affects opacity alone. The tip centre and the drawn endpoint share one physical position. A path or point with `Indicate` uses a temporary shadow in the dark theme. Its intensity follows the pulse back to zero. An explicit `glow: true` keeps the persistent glow.

## A ruler for the pen

In [One speed, two corners](../examples/uniform.mjs), start the pen at the left tick and watch it reach each mark at intervals of one third of a second. The upright ticks are perpendicular to the horizontal straightaways. The ticks on the arch are perpendicular to its local tangent. Their projected spacing on the horizontal axis changes as the path turns.

![A marker advancing along an arch with ticks at 90-pixel intervals](uniform.png)

```sh
node examples/uniform.mjs > uniform.json
npx lyranim export uniform.json -o uniform.html
npx lyranim render-video uniform.json -o uniform.mp4 --fps 120
```

The pen moves 270 CSS px per second. The two straight sections are each 252 px long. Both use repeated Bézier controls, so a linear change in the Bézier parameter would slow down at an endpoint.

On the arch, use a parameter *u* from −1 to 1. The screen coordinates are *x* = 480 + 216*u* − 72*u*³ and *y* = 140 + 216*u*². The speed with respect to *u* is 216(1 + *u*²). Integrating gives distance along the entire path *s* = 540 + 216*u* + 72*u*³. The arch therefore starts at *s* = 252 and ends at *s* = 828. The direction changes abruptly at the two corners. The distance clock keeps running through both.

At 120 fps the pen travels 2.25 CSS px per frame. The [raster check](../scripts/check-raster-ink.mjs) computes the expected position by bisecting the distance polynomial, then measures the centre of the coral dot directly in the exported PNGs. It also renders a fresh 60 fps sequence and compares every common image by SHA-256. See the [measurements](../gallery/performance/README.md#positions-in-the-exported-images).

![Three consecutive frames at each corner and the summit, on dark and light paper](ink-detail.png)

Each group shows the frame before, at and after a landmark. Read the first corner, the summit and the second corner from left to right. The groups are centred on frames 112, 240 and 368 respectively. Each frame covers the same 48 × 48 CSS px region within its group.

## Splines and matching outlines

For `hobbySpline`, choose `cyclic`, endpoint `curl`, a scalar `tension` or per-segment numbers or pairs of outgoing/incoming tensions (≥ 0.75). Endpoint angles are radians. The open and cyclic band systems match mock curvature as described in [MetaPost §339 onward](https://mirror.math.princeton.edu/pub/CTAN/info/knuth-pdf/mp/mp.pdf#page=145). The regression tests compare controls with MetaPost 2.10. `catmullRom` defaults to centripetal spacing.

`opticalMorph` normalizes winding, solves a continuous start shift, splits each curve at both sets of arc knots and adaptively subdivides cubic spans. The search uses flattened outlines for curved input. `cyclicAlignment` returns a shift as a fraction of the perimeter and a mean squared displacement in px².

The solver normalizes each polygon to unit perimeter. This rescales the phase-dependent cross term by a positive constant and leaves the minimizing phase unchanged. For the normalized integral E, integration by parts gives E″(φ) = 2 ∫ A′(s) · B′(s + φ) ds, so |E″| ≤ 2. On an interval of width h the chord minus u(1 − u)h², with u in [0, 1], therefore bounds E below. The search uses this bound to discard intervals that cannot improve the best cost. Between consecutive knot alignments the integral is cubic and its stationary points solve a quadratic. At widths below 3e−8 the secant error is at most 2.25e−16 in normalized units, before floating-point roundoff. An input requiring over 64 million knot visits in the search raises a range error. The tests include two identical 260-tip stars with different starting points, where coarse cyclic sampling missed the matching tip.

The crossing guard checks the linearly moving polygon at orientation events. It assumes simple contours and is limited by tessellation tolerance and floating-point precision. If the correspondence folds, it contracts and grows through a common point with zero speed and acceleration at the handoff.

### Closing a curve

Pass a path with `closed: true` on just one side of the morph. The curve changes topology only when its two ends meet. The solver slides the cut on the closed outline while keeping the open ends in order. It measures the winding of the open path with an implicit chord. That chord contributes no distance to the phase search. With A open and B closed the second derivative above acquires a boundary term −2(A(1) − A(0)) · B′(φ). The solver therefore increases the secant error bound by a factor of 1 + ‖A(1) − A(0)‖ in normalized coordinates. Swapping the paths reverses the same motion.

![Seven instants of an open square closing, with and without cut alignment, and a circle splitting from an arch](seam.png)

The coral path illustrates the crossing that occurs when the target order is used literally. In cyan the sides meet halfway along the missing edge. All four possible starting corners in either winding give this result. For a square of side 100 px, the area measured with the remaining gap closed by a chord is 10,000 − (6,250/3)t(1 − t) px².

`morphComponents` preserves component order. It partitions a single open stroke by the destination lengths. On a closed outline, a new component grows from the point nearest its target's mean vertex position. For a cubic span the solver checks endpoints and the roots of the derivative of squared distance, a polynomial of degree at most five. The last row shows a new circle leaving an arch between its two end knots.

Use `criticallyDampedSpring(position, velocity, target, elapsedSeconds, angularFrequency)` or a `SpringTrack` to keep the velocity when changing goals. During playback the player applies this solution to pointer drags and live slider changes. Paused edits and `player.setSlider(name, value, false)` are immediate. Use `player.playbackRate` for a positive time multiplier.

## Selectable math in motion

```ts
import { scene, tex, TransformMatchingTex } from "lyranim"

const tape = scene("Clear the denominator", function* () {
  const eq = tex(String.raw`\frac{a+b}{c}=d`, [480, 250], { size: 64 })
  yield TransformMatchingTex(eq, String.raw`a+b=c\cdot d`, { duration: 3, trail: true })
})
```

The parser reads the pinned KaTeX syntax tree and matches the largest identical groups before individual atoms. Repeated targets can depart from one source. Supply `substitutions: { a: "z" }` for renamed atoms or `pathArc` in radians for a specific path. A displayed fraction's denominator gets a separate lower lane by default. Explicit `{{...}}` marks at expression level and `\htmlId{...}{...}` retain v1 precedence. In `\frac{a}{{b+c}}`, the outer braces of the denominator are a required argument, so `b`, `+` and `c` can move separately. To move a whole fraction as one unit, use `{{\frac{a}{b+c}}}`. Macro-generated ranges are left alone. Unmapped material (including a fraction rule) fades. The original trust and expansion limits apply to both formulas.

Use `unmatched: "scale"` on a match to contract retiring atoms and grow incoming ones while keeping their ink opaque. Unmatched structures such as fraction bars still fade, and a substitution still cross-fades the renamed letter. The default is `unmatched: "fade"`. Study 28 uses the scale option for its new minus sign.

For an entire sentence or equation, `reveal: "scale"` on the text item makes `Write` expand it from the chosen alignment anchor. A second `Write` with reversed Bézier ordinates takes it out again. The ordinary left-to-right wipe remains the default.

```ts
import { scene, text, Write, wait } from "lyranim"

const tape = scene("Hold a question", function* () {
  const cue = text("Why does this order hold?", [480, 372], { reveal: "scale" })
  yield Write(cue, { duration: 0.3 })
  yield wait(1.5)
  yield Write(cue, { duration: 0.3, ease: [1, 1, 1, 0, 0, 0] })
})
```

For up to 48 matched terms the automatic path planner reserves shorter moves first. It samples 127 interior positions, finds the vertical offsets excluded by earlier glyph rectangles and takes a short clear lane when one fits within 2.25 em. A clone grows as it separates from its source. New operators wait for the previous occupant to leave. This is a sampled heuristic, so check tightly spaced or heavily scripted expressions. An explicit `pathArc` overrides the lane planner. Goal cards use a local rewrite on the available line. The common prefix stays visible while the changed subtree is replaced.

A row of a KaTeX matrix is a subtree, so a repeated entry can stay with its row during an exchange. In a standalone matrix permutation, Lyranim gives neighbouring cells room by opening the grid, scaling the letters and using a wider arc for transfers longer than three em. The fences retire before the exchange and return once the entries are in place. For a large matrix leave room around the equation for the outer arcs and inspect the intermediate positions. This is a layout heuristic. Set `pathArc` to choose the trajectory explicitly.

```ts
import { scene, tex, TransformMatchingTex } from "lyranim"

const tape = scene("Exchange two rows", function* () {
  const a = tex(String.raw`\begin{pmatrix}p&q\\p&r\end{pmatrix}`, [480, 270])
  yield TransformMatchingTex(a, String.raw`\begin{pmatrix}p&r\\p&q\end{pmatrix}`, { duration: 2 })
})
```

The parser distinguishes a subscript from an exponent even when both have the same source letter. If a small right-hand script and its base travel by the same vector, the planner reserves their shared footprint. The browser regression checks nine examples forward and backward at 60 Hz, including 2 × 2 and 3 × 3 transpositions, repeated rows, mixed scripts and bare accent arguments. The tolerance for two adjoining KaTeX ranges is 0.001 logical pixel.

The player preflights DOM ranges including spacing and script sizes on mounting a static cue, refreshing after web fonts load. Preflight for a newly generated dynamic formula occurs on first encounter. Then each frame sets transform matrices and opacity on the same selectable text. Pausing keeps the current text live. At the endpoint the unobstructed KaTeX formula replaces the transition. Collision audits separately measure rendered boxes, including the in-flight terms.

A `connect("source", "target")` arrow follows explicit `\htmlId` marks during a match. The link tracks the element's padded bounds independently of the glyph origin used for scaling. V6 dependency arrows use the same coordinates plus the classroom block offset or cinema camera. The regression in [tex-motion.test.mjs](../tests/tex-motion.test.mjs) instruments browser geometry reads over 601 forward and reverse seeks. A separate check compares endpoints with actual glyph elements to within 0.06 logical pixel during simultaneous transfer, scaling, camera and label movement. The two-block v6 fixture uses a 0.05 pixel tolerance. Classroom windowing reads the viewport before painting its visible blocks.

## Plan for a moving obstacle

```ts
import { TemporalLayoutSolver } from "lyranim"

const layout = new TemporalLayoutSolver({ fps: 24, gap: 3 }).solve(1, t => ({
  labels: [{ anchor: [480, 270], w: 50, h: 24, preserve: true }],
  ink: [{ a: [144 + 800*t, 245], b: [144 + 800*t, 295], radius: 3 }]
}))
if (!layout.clear) throw Error(JSON.stringify(layout.unresolved))
const [position] = layout.at(0.42)
```

The solver plans an entire track in seconds. Dynamic programming weighs displacement and speed, then a two-sided critically damped filter anticipates each crossing. Monotone Hermite interpolation stays inside the certified offset envelopes. Swept labels, fixed boxes and strokes are checked on every interval, including the smoothed result. The optional third argument to `solve` is a list of extra cue times.

The sampler may reuse a scratch object. Each grid state is independently snapshotted as data. Coordinates and times must be finite, and sizes, gaps and radii nonnegative. The combined grid can have up to 20,000 intervals. A stroke reserves a tube around the average of its endpoint segments. Its radius includes half the larger endpoint displacement, the maximum sampled stroke radius and a further half-interval of travel under the optional speed bound. This retains both observed positions even when the supplied bound is too small.

The guarantee is conditional. Keep the same number and order of labels, fixed boxes and line segments. With no speed bound, anchors, obstacle endpoints and box corners must move linearly between grid times, with radius bounded by its endpoint maximum. For nonlinear paths supply a valid `speedBound` in pixels per second, including changes in the obstacle envelope. The test is conservative and the candidate search is finite. Check `clear` and `unresolved` before claiming the result covers the interval. Increase the sampling rate or split the cue at topology changes when needed.

The player plans direct `MoveTo` and `MoveAlongPath` cues with preferred labels in primitive-only blocks. Use continuous routes and sequential motion. A single `alwaysRedraw` with matching point arrays also supports planning. The solver places knots at every redraw keyframe, including the ends, and looks up offsets by the same interpolated parameter during manual slider changes. This mode requires plain dot or polyline frames and no independent translations. Changes in topology, interactive vertex edits, generated models and legacy diagrams use live placement. Their sampled audit results carry no continuous guarantee.

For live placement the solver reserves the completed geometry, including the pen radius, even before a stroke is drawn. Dots can also reserve their full `MoveAlongPath` route. The audit always tests actual displayed ink. This keeps static labels steady during reveal and preserves error reporting for impossible layouts.

## Layout during a formula cue

Run `node scripts/check-compositor.mjs` after compilation. The check starts inside a prepared cue, matches the moving DOM nodes to Chromium's layer tree and seeks through 240 distinct interior times in each direction. It checks both the browser's cumulative layout counters and the individual layout events in its performance trace. It also checks that every moving term keeps its node and a 3D matrix, then seeks to the end and checks the native formula.

When opacity crosses one, an ordinary inline span can lose its stacking context. A compositor hint keeps each fading span on its layer throughout the match. The hint belongs to the temporary markup and disappears when the cue ends. Font preflight, entering or leaving a cue, resizing, the player controls and explicit layout audits can still require layout. A layer assignment in headless Chromium does not identify a physical GPU.

## Timing protocol

See the [v2.0.0 timing measurements](../gallery/performance/README.md) for all gallery runs, the interaction benchmarks, the three Studio editors and the effect of host load.

`npm run benchmark` uses Chromium at 960 logical pixels. It retains the direct triangle redraw and adds a captured pointer drag, an input event on the live sum slider and a seek through the fraction transfer. Each runs for 20 warm-up and 240 measured animation callbacks with the default clock and again with Chromium’s frame cap and GPU vsync disabled. The live controls use a taller viewport to include the controls below the 960 × 540 stage. No sample is discarded after warm-up. Both the elapsed interval and synchronous handler cost are reported. The 60 FPS and 8 ms p95 gates apply to the uncapped run. Default display pacing is about 16.7 ms on a 60 Hz display. Callback throughput is not a measurement of monitor refresh or a guarantee for every device.

A diagnostic with playback frozen and controls hidden produced a 17.6 ms p95 on the discrete sum slider. In a 180-frame trace all 21 slow callbacks followed values rounding to the same rectangle count. The live-control benchmark changes the goal during actual playback and includes repeated input values. CPU timing alone does not measure delivery cadence.

Run `npm run benchmark -- --gallery --both-themes` for an uncapped sweep of all 36 showcase timelines. It uses 20 warm-up and 240 measured callbacks per theme per study with the player controls visible. The playhead sweeps the full range including both endpoints. This measures interactive seek throughput. Add `--no-controls` to investigate browser pacing during static holds. With no changing clock or geometry Chromium can revert to 60 Hz pacing, even with the frame-rate limit disabled.
