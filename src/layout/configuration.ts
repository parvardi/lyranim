import { validPoint } from "../guards.js"
import { type XY, add, sub, rotate, scale, dist, norm, finite, count } from "../math.js"
import {
  type TemporalFrame,
  type Box,
  type Barrier,
  boxAt,
  expand,
  overlaps,
  clipped,
  intersects,
  solve,
} from "./index.js"

export type ConfigurationOptions = {
  /** Target display width and minimum label height in CSS pixels. */
  viewport?: number
  minHeight?: number
  /** Image of the original anchor centroid, in stage coordinates. */
  center?: XY
  angles?: number[]
  scales?: number[]
}
export type Configuration = {
  anchors: XY[]
  boxes: Box[]
  ink: Barrier[]
  angle: number
  scale: number
  cost: number
  violations: string[]
}

/** Search similarity transforms without stretching a construction. The
 * aperture and reserved boxes stay fixed. Labels remain upright. */
export function solveConfiguration(
  frame: TemporalFrame,
  options?: ConfigurationOptions,
): Configuration {
  const { labels, ink = [], fixed = [] } = frame
  const {
    viewport = 320,
    minHeight = 12,
    angles = [0, 0.25, -0.25, 0.5, -0.5, Math.PI / 2],
    scales = [1, 0.85, 1.2, 0.65],
  } = options ?? {}
  const n = count(labels.length, 128)
  if (
    count(angles.length, 128) * count(scales.length, 128) * n * (n + ink.length + fixed.length) >
    250000
  )
    throw RangeError("Layout budget exceeded")
  const origin = scale(
    labels.reduce((p, l) => add(p, l.anchor), [0, 0] as XY),
    1 / n,
  )
  const center = options?.center ?? origin
  finite(...angles)
  function point(p: XY) {
    if (!validPoint(p)) throw RangeError("Invalid point")
    return p
  }
  point(center)
  function positive(...values: number[]) {
    if (!values.every((v) => v > 0 && Number.isFinite(v))) throw RangeError("Invalid layout")
  }
  positive(viewport, minHeight, ...scales)
  for (const s of ink) {
    point(s.a)
    point(s.b)
    finite(s.radius)
    if (s.radius < 0) throw RangeError("Invalid radius")
  }
  for (const box of fixed) {
    finite(box.x, box.y)
    positive(box.w, box.h)
  }
  const pad = 960 / viewport
  const sized = labels.map((l) => {
    positive(l.w, l.h)
    point(l.anchor)
    if (l.normal !== undefined) point(l.normal)
    finite(l.gap ?? 0)
    if ((l.gap ?? 0) < 0) throw RangeError("Invalid gap")
    const k = Math.max(1, (minHeight * pad) / l.h)
    const w = l.w * k + 2 * pad,
      h = l.h * k + 2 * pad
    positive(w, h)
    return { ...l, w, h }
  })
  let best: Configuration | undefined
  for (const angle of angles)
    for (const z of scales) {
      const transform = (p: XY) => point(add(center, scale(rotate(sub(p, origin), angle), z)))
      const edges = ink.map((s) => ({ a: transform(s.a), b: transform(s.b), radius: s.radius }))
      const anchors = labels.map((l) => transform(l.anchor))
      // A preserved label is centered at its own preferred position, not
      // attached to a dot. Reserve the dot only for ordinary point labels.
      const marks = anchors
        .filter((_, i) => !labels[i].preserve)
        .map((a) => ({ a, b: a, radius: 5 }))
      const obstacles = edges.concat(marks)
      const padded = solve(
        sized.map((l, i) => {
          const a = anchors[i],
            v = sub(a, center)
          return {
            ...l,
            anchor: a,
            normal: l.normal ? rotate(l.normal, angle) : norm(v) > 1e-9 ? v : [0, -1],
          }
        }),
        obstacles,
        fixed,
      )
      const violations: string[] = []
      obstacles.forEach(({ a, b, radius }, i) => {
        if ([a, b].some((p) => clipped(boxAt(p, 2 * radius, 2 * radius))))
          violations.push("clip " + i)
        if (fixed.some((b) => intersects(b, obstacles[i]))) violations.push("obstacle " + i)
      })
      let cost = 10 * (Math.abs(angle) + Math.abs(Math.log(z)))
      padded.forEach((b, i) => {
        if (
          clipped(b) ||
          obstacles.some((s) => intersects(b, s)) ||
          fixed.some((x) => overlaps(b, x)) ||
          padded.some((v, j) => j < i && overlaps(b, v))
        )
          violations.push("label " + i)
        cost += dist(anchors[i], [b.x + b.w / 2, b.y + b.h / 2]) / n
      })
      // Quantize only the secondary objective, leaving the collision tests exact.
      cost = Math.round(cost * 1e6) / 1e6
      if (
        !best ||
        violations.length < best.violations.length ||
        (violations.length === best.violations.length && cost < best.cost)
      )
        best = {
          angle,
          scale: z,
          anchors,
          boxes: padded.map((b) => expand(b, -pad)),
          ink: edges,
          cost,
          violations,
        }
    }
  return best!
}
