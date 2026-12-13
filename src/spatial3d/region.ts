import { type XY, type XYZ, TAU, clamp, mod } from "../math.js"
import { unit3, dot3, cross3, scale3, add3 } from "../geometry/index.js"
import { type View, observer, knots, curvedSpans, minus, norm2 } from "./visibility.js"

/** Clip intersecting hemispheres on the unit sphere to the visible cap.
 * Each inequality n·x ≥ d contributes boundary arcs, oriented so that
 * the patch is on their left. Only the last inequality may have d > 0. */
export function sphericalPatch(stage: View, inward: XYZ[]): XY[][] {
  const { direction, eye } = observer(stage)
  const rim = eye ? 1 / stage.camera.focal : 0
  if (rim >= 1) throw RangeError("Camera must be outside the sphere")
  const planes = [{ n: direction, d: rim }]
  for (const x of inward) {
    const n = unit3(x)
    if (planes.some((p) => dot3(p.n, n) > 1 - 1e-14)) continue
    if (planes.some((p) => dot3(p.n, n) < -1 + 1e-14)) return []
    planes.push({ n, d: 0 })
  }
  const fragments: { start: XYZ; end: XYZ; points: XY[] }[] = []
  for (const q of planes) {
    const { n, d } = q
    const u = unit3(cross3(n, Math.abs(n[0]) > 0.7 ? [0, 1, 0] : [1, 0, 0])),
      v = cross3(n, u)
    const radius = Math.sqrt(1 - d * d),
      center = scale3(n, d)
    const curve = (f: number) =>
      add3(
        center,
        add3(scale3(u, radius * Math.cos(f * TAU)), scale3(v, radius * Math.sin(f * TAU))),
      )
    const events: number[] = []
    for (const p of planes)
      if (p !== q) {
        const a = radius * dot3(p.n, u),
          b = radius * dot3(p.n, v),
          c = p.d - dot3(p.n, center)
        const r = Math.hypot(a, b)
        if (r < 1e-13 || Math.abs(c) > r) continue
        const start = Math.atan2(b, a),
          sweep = Math.acos(clamp(c / r, -1, 1))
        for (const angle of [start - sweep, start + sweep]) events.push(mod(angle / TAU, 1))
      }
    const t = knots(events)
    for (let i = 1; i < t.length; i++) {
      const a = t[i - 1],
        b = t[i],
        middle = curve((a + b) / 2)
      if (planes.some((p) => p !== q && dot3(middle, p.n) < p.d - 1e-11)) continue
      const arc = curvedSpans(
        stage,
        (x) => curve(a + x * (b - a)),
        [],
        () => false,
        1 / (16 * (b - a)),
      )[0]
      fragments.push({ start: curve(a), end: curve(b), points: arc.points })
    }
  }
  const rings: XY[][] = []
  while (fragments.length) {
    const { start, points, end } = fragments.pop()!
    let cursor = end
    while (norm2(minus(cursor, start)) > 1e-16) {
      const i = fragments.findIndex((f) => norm2(minus(f.start, cursor)) < 1e-16)
      if (i < 0) throw Error("Spherical clipping failed to close")
      const next = fragments.splice(i, 1)[0]
      points.push(...next.points.slice(1))
      cursor = next.end
    }
    if (points.length > 2) {
      points[points.length - 1] = points[0]
      rings.push(points)
    }
  }
  return rings
}
