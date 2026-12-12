import { type XY, angle, add, clamp, cis, dist, mix, seq, TAU, finite } from "../math.js"
import { criticallyDampedSpring } from "../easing.js"
import {
  type Box,
  type Barrier,
  type Placement,
  boxAt,
  expand,
  intersects,
  overlaps,
  clipped,
} from "./index.js"
export type TemporalFrame = { labels: Placement[]; ink?: Barrier[]; fixed?: Box[] }
export type TemporalOptions = {
  width?: number
  height?: number
  fps?: number
  gap?: number
  omega?: number
  /** Bound in px/s on every moving anchor, corner and obstacle endpoint.
   * Omit for piecewise affine geometry on the supplied time grid. */
  speedBound?: number
  maxOffset?: number
}
const hull = (a: Box, b: Box): Box => {
  const x = Math.min(a.x, b.x),
    y = Math.min(a.y, b.y)
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }
}
const placement = (p: Placement, offset: XY) => boxAt(add(p.anchor, offset), p.w, p.h)
function smoothTrack(raw: XY[], times: number[], omega: number, dir: number) {
  const result: XY[] = [],
    n = raw.length
  let point = raw[dir > 0 ? 0 : n - 1],
    v: XY = [0, 0]
  for (let j = 0; j < n; j++) {
    const i = dir > 0 ? j : n - 1 - j,
      dt = j ? Math.abs(times[i] - times[i - dir]) : 0
    point = point.map((u, k) => {
      const p = criticallyDampedSpring(u, v[k], raw[i][k], dt, omega)
      v[k] = p.velocity
      return p.value
    }) as XY
    result[i] = point
  }
  return result
}
// Monotone Hermite interpolation keeps each coordinate inside its endpoint
// envelope. The same envelope is used during collision certification.
function curve(points: XY[], times: number[]) {
  const slopes = points.map((p, i) =>
    p.map((_, k) => {
      if (!i || i === points.length - 1) return 0
      const a = (p[k] - points[i - 1][k]) / (times[i] - times[i - 1])
      const b = (points[i + 1][k] - p[k]) / (times[i + 1] - times[i])
      const slope = a * b > 0 ? 2 / (1 / a + 1 / b) : 0
      return Number.isFinite(slope) ? slope : 0
    }),
  )
  return (i: number, t: number) => {
    const dt = times[i + 1] - times[i],
      u = (t - times[i]) / dt
    return points[i].map(
      (p, k) =>
        p +
        (points[i + 1][k] - p) * u * u * (3 - 2 * u) +
        dt * u * (1 - u) * ((1 - u) * slopes[i][k] - u * slopes[i + 1][k]),
    ) as XY
  }
}

/** Space-time planning, with conservative swept boxes over every interval.
 * Obstacles and labels must have stable identity and ordering. Infeasible
 * layouts report unresolved spans, never silently delete labels. */
export class TemporalLayoutSolver {
  constructor(public options: TemporalOptions = {}) {}
  solve(duration: number, sample: (seconds: number) => TemporalFrame, events: number[] = []) {
    const {
      width = 960,
      height = 540,
      fps = 16,
      gap = 3,
      omega = 22,
      speedBound,
      maxOffset = 136,
    } = this.options
    if (!(
      duration > 0 &&
      width > 0 &&
      height > 0 &&
      fps > 0 &&
      gap >= 0 &&
      omega > 0 &&
      maxOffset > 0 &&
      (speedBound ?? 0) >= 0 &&
      Number.isFinite(duration + width + height + fps + gap + omega + maxOffset + (speedBound ?? 0))
    ))
      throw RangeError("Invalid layout parameters")
    const n = Math.max(1, Math.ceil(duration * fps))
    if (n > 20000 || events.some((t) => !(Number.isFinite(t) && t >= 0 && t <= duration)))
      throw RangeError("Invalid layout time grid")
    const times = [...new Set([...seq(n + 1, (i) => duration * (i / n)), ...events])].sort(
      (a, b) => a - b,
    )
    if (times.length > 20001) throw RangeError("Invalid layout time grid")
    const size = (...values: number[]) => {
      if (values.some((x) => !(x >= 0 && Number.isFinite(x))))
        throw RangeError("Invalid layout size")
    }
    const check = (t: number) => {
      const frame = sample(t)
      for (const {
        anchor: [x, y],
        w,
        h,
        gap = 0,
        normal = [0, 0],
      } of frame.labels) {
        finite(x, y, normal[0], normal[1])
        size(w, h, gap)
      }
      for (const { a, b, radius } of frame.ink ?? []) {
        finite(a[0], a[1], b[0], b[1])
        size(radius)
      }
      for (const { x, y, w, h } of frame.fixed ?? []) {
        finite(x, y)
        size(w, h)
      }
      return frame
    }
    // A sampler may update one scratch geometry in place on every call.
    const frames = times.map((t) => structuredClone(check(t))),
      head = frames[0]
    if (
      frames.some(
        (f) =>
          f.labels.length !== head.labels.length ||
          (f.ink?.length ?? 0) !== (head.ink?.length ?? 0) ||
          (f.fixed?.length ?? 0) !== (head.fixed?.length ?? 0),
      )
    )
      throw RangeError("Changing topology requires separate kinetic cues")
    const intervals = frames.slice(1).map((b, i) => {
      const a = frames[i],
        pad = ((speedBound ?? 0) * (times[i + 1] - times[i])) / 2
      const fixed = (a.fixed ?? []).map((q, j) => expand(hull(q, b.fixed![j]), pad))
      const ink = (a.ink ?? []).map((q, j) => {
        const r = b.ink![j]
        const radius = Math.max(q.radius, r.radius)
        // Both samples lie in this tube. The nearest sample is at most
        // half an interval away, so pad once for nonlinear travel.
        return {
          a: mix(q.a, r.a, 0.5),
          b: mix(q.b, r.b, 0.5),
          radius: radius + pad + 0.5 * Math.max(dist(q.a, r.a), dist(q.b, r.b)),
        }
      })
      return { fixed, ink, pad }
    })
    const unresolved: { label: number; start: number; end: number }[] = []
    const tracks = head.labels.map((label, j) => {
      const swept = (i: number, u: XY, v: XY) => {
        const a = frames[i].labels[j],
          b = frames[i + 1].labels[j]
        const p = placement(a, [0, 0]),
          q = placement(b, [0, 0])
        const box = hull(p, q)
        box.x += Math.min(u[0], v[0])
        box.y += Math.min(u[1], v[1])
        box.w += Math.abs(v[0] - u[0])
        box.h += Math.abs(v[1] - u[1])
        return expand(box, intervals[i].pad)
      }
      const clear = (i: number, u: XY, v: XY) => {
        const box = expand(swept(i, u, v), gap),
          { ink, fixed } = intervals[i]
        return (
          !clipped(box, width, height) &&
          !fixed.some((p) => overlaps(box, p)) &&
          !ink.some((p) => intersects(box, p))
        )
      }
      const ok = (p: XY[]) => intervals.every((_, i) => clear(i, p[i], p[i + 1]))
      const base = label.normal ? angle(label.normal) : -Math.PI / 2
      const candidates: { p: XY; cost: number }[] = label.preserve ? [{ p: [0, 0], cost: 0 }] : []
      for (const r of [0, 10, 24, 44, 70, 100, 136, maxOffset]) {
        if (r > maxOffset) continue
        for (let k = 0; k < 16; k++) {
          const t = (TAU * k) / 16,
            u = cis(base + t)
          const len =
            (label.gap ?? 9) +
            r +
            Math.min(label.w / (2 * Math.abs(u[0])), label.h / (2 * Math.abs(u[1])))
          if (!(len <= maxOffset)) continue
          candidates.push({
            p: [u[0] * len, u[1] * len],
            cost: 1 + (label.preserve ? len * len : r * r) + 210 * (1 - Math.cos(t)),
          })
        }
      }
      if (!candidates.length) candidates.push({ p: [0, 0], cost: 1 })
      const primary = frames.map(() => candidates[0].p)
      let track = primary
      if (!ok(primary)) {
        // Dynamic programming includes velocity, placement preference and all
        // intervening obstacle sweeps, so motion anticipates future crossings.
        const prev: number[][] = []
        let energy = candidates.map((c) => c.cost * (label.preserve ? 1e6 : 1))
        for (let i = 0; i < intervals.length; i++) {
          const back: number[] = [],
            dt = times[i + 1] - times[i]
          const order = energy
            .map((_, i) => i)
            .filter((i) => Number.isFinite(energy[i]))
            .sort((a, b) => energy[a] - energy[b])
          energy = candidates.map(({ p, cost }) => {
            let best = Infinity,
              source = -1
            for (const k of order) {
              if (energy[k] >= best) break
              const q = candidates[k].p
              const travel = (((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2) * 0.012) / (dt * dt)
              if (energy[k] + travel >= best || !clear(i, q, p)) continue
              best = energy[k] + travel
              source = k
            }
            back.push(source)
            return best + cost * (label.preserve && i === intervals.length - 1 ? 1e6 : 1)
          })
          prev.push(back)
        }
        let k = energy.indexOf(Math.min(...energy))
        if (Number.isFinite(energy[k])) {
          const raw: XY[] = []
          for (let i = times.length - 1; i >= 0; i--) {
            raw[i] = candidates[k].p
            if (i) k = prev[i - 1][k]
          }
          track = raw
          // Widen short avoidance peaks before filtering. Otherwise a
          // low-pass filter pulls the curve back through a fast obstacle.
          search: for (const anticipation of [3.5, 2, 1, 0]) {
            const wide = raw.map((p, i) => {
              let result = p
              const window = Math.min(64, Math.ceil((anticipation * fps) / omega))
              for (
                let j = Math.max(1, i - window);
                j <= Math.min(raw.length - 2, i + window);
                j++
              ) {
                if (Math.abs(times[j] - times[i]) > anticipation / omega) continue
                if (Math.hypot(...raw[j]) > Math.hypot(...result)) result = raw[j]
              }
              return result
            })
            const a = smoothTrack(wide, times, omega, 1),
              b = smoothTrack(wide, times, omega, -1)
            for (const blend of [1, 0.75, 0.5, 0.25, 0.125]) {
              const proposal = raw.map((q, i) =>
                !i || i === raw.length - 1 ? q : mix(q, mix(a[i], b[i], 0.5), blend),
              )
              if (ok(proposal)) {
                track = proposal
                break search
              }
            }
          }
        }
      }
      intervals.forEach(({ fixed }, i) => {
        const a = track[i],
          b = track[i + 1]
        if (!clear(i, a, b)) unresolved.push({ label: j, start: times[i], end: times[i + 1] })
        fixed.push(swept(i, a, b))
      })
      return curve(track, times)
    })
    const offsets = (seconds: number) => {
      finite(seconds)
      const t = clamp(seconds, 0, duration)
      let l = 0,
        h = times.length - 1
      while (h - l > 1) {
        const m = (l + h) >>> 1
        if (times[m] > t) h = m
        else l = m
      }
      return tracks.map((fn) => fn(l, t))
    }
    const at = (t: number) => {
      const delta = offsets(t)
      const f = check(clamp(t, 0, duration))
      return delta.map((v, i) => placement(f.labels[i], v))
    }
    return { times, offsets, at, unresolved, clear: !unresolved.length }
  }
}
