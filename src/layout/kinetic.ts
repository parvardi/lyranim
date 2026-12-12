import { type XY, add, dist } from "../math.js"
import { type Block, type TextItem, atTime, type Timing } from "../tape.js"
import { measured } from "../geometry/arc-length.js"
import { boxAt, barriers, type Barrier, type Box, type Placement } from "./index.js"
import { TemporalLayoutSolver } from "./temporal-solver.js"

/** A seek-independent prepass for moving declarative geometry. Reserve the
 * full reveal envelope, including pen and arrow extents, throughout each cue. */
export function kineticLayout(block: Block, end: number, labels: Map<TextItem, XY>) {
  const duration = end - block.start
  if (duration <= 0 || !labels.size || ![...labels.keys()].some((x) => x.prefer)) return
  let active = false,
    speed = 0
  const events: number[] = []
  const rate = (e: Timing) => {
    if (!e.duration) return 0
    const k = e.ease
    if (Array.isArray(k))
      return (
        ((k.length - 1) * Math.max(...k.slice(1).map((v, i) => Math.abs(v - k[i])))) / e.duration
      )
    return (
      (k === "linear"
        ? 1
        : k === "spring"
          ? 4
          : k === "wiggle"
            ? 24
            : k === "runningStart"
              ? 6
              : k === "thereAndBack"
                ? 4
                : 2) / e.duration
    )
  }
  for (const p of block.items) {
    if (p.kind === "legacy" || p.kind === "model" || p.kind === "redraw") return
    let prev = "at" in p ? p.at : p.kind === "path" ? p.points[0] : undefined
    for (const e of p.effects ?? []) {
      if (e.kind === "morph" || e.kind === "match") return
      if (!prev || (e.kind !== "move" && e.kind !== "along")) continue
      active = true
      events.push(e.start - block.start, e.start + e.duration - block.start)
      if (e.kind === "along") {
        const lut = measured(e.route)
        speed = Math.max(speed, lut.length * rate(e))
        prev = lut.pointAt(1)
      } else {
        const a = Math.abs(e.pathArc ?? 0) / 2
        speed = Math.max(speed, dist(prev, e.to) * (a ? a / Math.sin(a) : 1) * rate(e))
        prev = e.to
      }
    }
  }
  if (!active) return
  const fps = Math.max(16, Math.min(120, Math.ceil(speed / 12)))
  const solver = new TemporalLayoutSolver({
    height: block.height,
    fps: Math.min(fps, 1600 / duration),
    speedBound: speed,
  })
  const sample = (seconds: number) => {
    const t = seconds + block.start
    const ink: Barrier[] = [],
      fixed: Box[] = [],
      moving: Placement[] = []
    for (const p of block.items) {
      if (p.kind === "tex" || p.kind === "text") {
        const size = labels.get(p)
        if (!size) continue
        const [w, h] = size
        const anchor = add(p.at, atTime(p, t).offset)
        anchor[0] += p.align === "left" ? w / 2 : p.align === "right" ? -w / 2 : 0
        if (p.prefer)
          moving.push({
            anchor,
            w,
            h,
            normal: p.normal,
            gap: p.gap,
            preserve: p.prefer === "avoid",
          })
        else fixed.push(boxAt(anchor, w, h))
      } else if (p.kind === "dot") {
        const a = add(p.at, atTime(p, t).offset)
        ink.push({
          a,
          b: a,
          radius: (p.radius ?? 5) * (p.effects?.some((e) => e.kind === "indicate") ? 1.45 : 1),
        })
      } else if (p.kind === "path") {
        const offset = atTime(p, t).offset
        let w = p.width ?? 2.5
        if (p.effects?.some((e) => e.kind === "indicate")) w *= 1.6
        if (p.effects?.some((e) => e.kind === "create" || e.kind === "write"))
          w = Math.max(4, 2.5 * w)
        if (p.arrow) w = Math.max(14, w)
        for (const segment of barriers(
          p.points.map((q) => add(q, offset)),
          w,
          p.closed,
        ))
          ink.push(segment)
      }
    }
    return { labels: moving, fixed, ink }
  }
  const plan = solver.solve(
    duration,
    sample,
    events.filter((t) => t >= 0 && t <= duration),
  )
  return { plan, labels: [...labels.keys()].filter((q) => q.prefer) }
}
