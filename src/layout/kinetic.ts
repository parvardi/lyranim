import { type XY, add, dist, clamp } from "../math.js"
import {
  type Block,
  type Dot,
  type Path,
  type TextItem,
  atTime,
  arcMix,
  progress,
  redrawFrame,
  type Timing,
} from "../tape.js"
import { ease } from "../easing.js"
import { measured } from "../geometry/arc-length.js"
import { boxAt, barriers, type Barrier, type Box, type Placement } from "./index.js"
import { TemporalLayoutSolver } from "./temporal-solver.js"

/** Let a label see the entire stroke and the pen tip before a Create begins.
 * Otherwise its least-cost angle can jump the instant the tip reaches it. */
export function reservePath(ink: Barrier[], p: Path, offset?: XY) {
  let w = p.width ?? 2.5
  if (!w && !p.fill) return
  if (p.effects?.some((e) => e.kind === "indicate")) w *= 1.6
  if (p.effects?.some((e) => e.kind === "create" || e.kind === "write")) w = Math.max(4, 2.5 * w)
  if (p.arrow) w = Math.max(14, w)
  const points = offset ? p.points.map((q) => add(q, offset)) : p.points
  for (const segment of barriers(points, w, p.closed)) ink.push(segment)
}
export function reserveDot(ink: Barrier[], p: Dot, a: XY, swept = false) {
  const radius = (p.radius ?? 5) * (p.effects?.some((e) => e.kind === "indicate") ? 1.45 : 1)
  if (swept) {
    const routes = p.effects?.filter((e) => e.kind === "along" && e.route.points.length > 1)
    if (routes?.length && !p.effects?.some((e) => e.kind === "move")) {
      for (const e of routes)
        if (e.kind === "along")
          for (const b of barriers(e.route.points, 2 * radius, e.route.closed)) ink.push(b)
      if (routes.some((e) => e.kind === "along" && dist(p.at, e.route.points[0]) < 1e-6)) return
    }
  }
  ink.push({ a, b: a, radius })
}

/** A seek-independent prepass for moving declarative geometry. Reserve the
 * full reveal envelope, including pen and arrow extents, throughout each cue. */
export function kineticLayout(block: Block, end: number, labels: Map<TextItem, XY>) {
  // A sampled redraw interpolates linearly between adjacent point arrays.
  // Plan on that parameter, then map both playback and slider edits onto it.
  const redraw = block.items.find((p) => p.kind === "redraw")
  const duration = redraw?.timing.duration ?? end - block.start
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
    if (p.kind === "legacy" || p.kind === "model") return
    if (p.kind === "redraw") {
      if (p !== redraw || p.effects?.length || p.frames.length < 2 || p.frames.length > 1601) return
      const base = p.frames[0]
      if (
        p.frames.some(
          (frame) =>
            frame.length !== base.length ||
            frame.some((q, j) => {
              const prev = base[j]
              if (q.effects?.length) return true
              if (q.kind === "dot") return prev.kind !== "dot"
              return (
                q.kind !== "path" ||
                prev.kind !== "path" ||
                q.cubics ||
                q.dock ||
                q.closed !== prev.closed ||
                q.points.length !== prev.points.length ||
                (q.width === 0 && !q.fill)
              )
            }),
        )
      )
        return
      active = true
      continue
    }
    let prev = "at" in p ? p.at : p.kind === "path" ? p.points[0] : undefined
    for (const e of p.effects ?? []) {
      if (e.kind === "morph" || e.kind === "match" || (e.kind === "move" && e.scale !== undefined))
        return
      if (!prev || (e.kind !== "move" && e.kind !== "along")) continue
      if (redraw) return
      active = true
      events.push(e.start - block.start, e.start + e.duration - block.start)
      if (e.kind === "along") {
        const lut = measured(e.route)
        speed = Math.max(speed, lut.length * rate(e))
        prev = lut.pointAt(ease(e.ease, 1))
      } else {
        const a = Math.abs(e.pathArc ?? 0) / 2
        speed = Math.max(speed, dist(prev, e.to) * (a ? a / Math.sin(a) : 1) * rate(e))
        prev = arcMix(prev, e.to, ease(e.ease, 1), e.pathArc)
      }
    }
  }
  if (!active) return
  let fps = Math.max(16, Math.min(120, Math.ceil(speed / 12)))
  if (redraw) {
    const n = redraw.frames.length - 1
    const subdivisions = Math.min(
      Math.floor(1600 / n),
      Math.max(1, Math.ceil((duration * fps) / n)),
    )
    // ceil(duration * fps) must be an integer multiple of n, even in floating point.
    fps = (subdivisions * n - 0.01) / duration
  }
  const solver = new TemporalLayoutSolver({
    height: block.height,
    fps: Math.min(fps, 1600 / duration),
    speedBound: redraw ? undefined : speed,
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
      } else if (p.kind === "redraw") {
        for (const q of redrawFrame(
          { ...p, timing: { start: 0, duration, ease: "linear" } },
          seconds,
          {},
        )) {
          if (q.kind === "dot") reserveDot(ink, q, q.at)
          if (q.kind === "path") reservePath(ink, q)
        }
      } else if (p.kind === "dot") reserveDot(ink, p, add(p.at, atTime(p, t).offset))
      else if (p.kind === "path") reservePath(ink, p, atTime(p, t).offset)
    }
    return { labels: moving, fixed, ink }
  }
  const plan = solver.solve(
    duration,
    sample,
    events.filter((t) => t >= 0 && t <= duration),
  )
  const offsets = (t: number, params: Record<string, number>) => {
    if (!redraw) return plan.offsets(t - block.start)
    const {
      slider,
      range: [a, b],
      timing,
    } = redraw
    const f =
      slider && a !== b && Object.hasOwn(params, slider)
        ? (params[slider] - a) / (b - a)
        : progress(t, timing)
    return plan.offsets(clamp(f) * duration)
  }
  return { plan, offsets, labels: [...labels.keys()].filter((q) => q.prefer) }
}
