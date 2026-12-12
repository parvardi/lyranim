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

Each cubic has four points, including both ends. `path` accepts ordinary point arrays and continuous chains of cubics. A tape carries both control points and tessellated geometry. Keep tape arrays immutable during playback. `new ArcLengthLUT(curve)` measures once. Its `parameterAt(s)` takes absolute distance, while `pointAt(f)`, `prefix(f)` and `constantSpeedDraw(curve, f)` use a fraction of the total length. Straight spans use Euclidean distance. Curved spans use adaptive 12-point Gauss–Legendre quadrature with a local 2e−12 absolute/relative refinement threshold, bracketed Newton inversion and bisection near zero speed. This is floating-point integration. It does not certify an error bound for arbitrary input. The exact Bézier prefix and its glowing endpoint share the same split. Use separate paths at discontinuities. `drawBranches` budgets distance across finite branches without connecting them.

For `hobbySpline`, choose `cyclic`, endpoint `curl`, a scalar `tension` or per-segment numbers or pairs of outgoing/incoming tensions (≥ 0.75). Endpoint angles are radians. The open and cyclic band systems match mock curvature as described in [MetaPost §339 onward](https://mirror.math.princeton.edu/pub/CTAN/info/knuth-pdf/mp/mp.pdf#page=145). The regression tests compare controls with MetaPost 2.10. `catmullRom` defaults to centripetal spacing.

`opticalMorph` normalizes winding, solves a continuous start shift, splits each curve at both sets of arc knots and adaptively subdivides cubic spans. For polygons with at most 4096 knot pairs, it minimizes the piecewise cubic integral over every phase interval. Denser outlines use a 256-sample cyclic search and continuous local refinement of the four best minima. The search uses flattened outlines for curved input. The crossing guard checks the linearly moving polygon at orientation events. It assumes simple contours and is limited by tessellation tolerance and floating-point precision. If the correspondence folds, it contracts and grows through a common point. Open-to-closed paths join their ends at completion. `morphComponents` supports multiple contours, partitions open strokes by destination lengths and grows extra closed components from a boundary vertex.

Use `criticallyDampedSpring(position, velocity, target, elapsedSeconds, angularFrequency)` or a `SpringTrack` to keep the velocity when changing goals. During playback the player applies this solution to pointer drags and live slider changes. Paused edits and `player.setSlider(name, value, false)` are immediate. Use `player.playbackRate` for a positive time multiplier.

## Selectable math in motion

```ts
const eq = tex(String.raw`\frac{a+b}{c}=d`, [480, 250], { size: 64 })
yield TransformMatchingTex(eq, String.raw`a+b=c\cdot d`, { duration: 3, trail: true })
```

The parser reads the pinned KaTeX syntax tree and matches the largest identical groups before individual atoms. Repeated targets can depart from one source. Supply `substitutions: { a: "z" }` for renamed atoms or `pathArc` in radians for a specific path. A displayed fraction's denominator gets a separate lower lane by default. Explicit `{{...}}` and `\htmlId{...}{...}` retain v1 precedence. Macro-generated ranges are left alone. Unmapped material (including a fraction rule) fades. The original trust and expansion limits apply to both formulas.

The player preflights DOM ranges including spacing and script sizes on mounting a static cue, refreshing after web fonts load. Preflight for a newly generated dynamic formula occurs on first encounter. Then each frame sets transform matrices and opacity on the same selectable text. Pausing keeps the current text live. At the endpoint the unobstructed KaTeX formula replaces the transition. Collision audits separately measure rendered boxes, including the in-flight terms.
