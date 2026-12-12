import { type XY, type Bounds, clamp, mix, lerp, samples, finite, inside } from "../math.js"
import { type Primitive, type Color, dotAt, path } from "../tape.js"
import {
  type Derivative,
  type SystemName,
  boundaryDistance,
  rk45Trajectory,
  odeSystems,
} from "./ode.js"

export type PhaseField = { bounds: Bounds; vectors: XY[][] }
export type ODEModel = {
  type: "ode"
  system: SystemName | PhaseField
  initial: number[]
  parameters?: number[]
  horizon: number
  samples?: number
  handle?: string
  origin?: XY
  bounds?: Bounds
  color?: Color
  guide?: boolean
}

type Live = ODEModel & { center: XY; scale: number }
/** Bake a custom autonomous planar field into bounded, executable-free data.
 * Rows advance along positive y. A tape interpolates these samples bilinearly. */
export function samplePhaseField(field: (p: XY) => XY, bounds: Bounds, n = 24, m = n): PhaseField {
  const [l, r, b, t] = bounds
  finite(...bounds)
  if (!(l < r && b < t && n <= 128 && m <= 128)) throw RangeError("Invalid phase lattice")
  const vectors = samples(m, (v) =>
    samples(n, (u) => {
      const w = field([lerp(l, r, u), lerp(b, t, v)])
      finite(...w)
      return w
    }),
  )
  return { bounds, vectors }
}
export function phaseDerivative({ bounds: [l, r, b, t], vectors: a }: PhaseField): Derivative {
  const n = a[0].length - 1,
    m = a.length - 1
  return (_time, [x, y]) => {
    const u = clamp((x - l) / (r - l)) * n,
      v = clamp((y - b) / (t - b)) * m
    const i = Math.min(n - 1, Math.floor(u)),
      j = Math.min(m - 1, Math.floor(v))
    const row = (k: number) => mix(a[k][i], a[k][i + 1], u - i)
    return mix(row(j), row(j + 1), v - j)
  }
}
function coordinateMap(m: Live) {
  const [cx, cy] = m.center,
    s = m.scale,
    [ox, oy] = m.origin ?? (m.system === "lorenz" ? [0, 25] : [0, 0])
  const screen = ([x, y]: XY): XY => [cx + s * (x - ox), cy - s * (y - oy)]
  const undo = ([x, y]: XY): XY => [(x - cx) / s + ox, (cy - y) / s + oy]
  const plane = (p: number[]): XY => [p[0], p[m.system === "lorenz" ? 2 : 1]]
  const bounds = m.bounds ?? (typeof m.system === "object" ? m.system.bounds : undefined)
  return { screen, undo, plane, bounds }
}
export function phaseDragBounds(m: Live): Bounds | undefined {
  const { screen, bounds } = coordinateMap(m)
  if (!bounds) return
  const [l, r, b, t] = bounds
  const a = screen([l, t]),
    d = screen([r, b])
  return [a[0], d[0], a[1], d[1]]
}
function trajectory(m: Live, drag?: XY) {
  const { screen, plane, bounds, undo } = coordinateMap(m)
  const y = m.initial.slice()
  if (drag) {
    const [u, v] = undo(drag)
    y[0] = bounds ? clamp(u, bounds[0], bounds[1]) : u
    y[m.system === "lorenz" ? 2 : 1] = bounds ? clamp(v, bounds[2], bounds[3]) : v
  }
  if (bounds && !inside(plane(y), bounds)) throw RangeError("Initial state outside phase window")
  const f = m.system,
    params = m.parameters ?? []
  const field: Derivative =
    typeof f === "string" ? (t, x) => odeSystems[f](t, x, ...params) : phaseDerivative(f)
  const event = bounds ? (_t: number, x: number[]) => boundaryDistance(bounds, plane(x)) : undefined
  const leaves =
    bounds &&
    boundaryDistance(bounds, plane(y)) === 0 &&
    !inside(plane(field(0, y).map((v, i) => y[i] + v * 1e-9)), bounds)
  const s = rk45Trajectory(field, y, leaves ? 0 : m.horizon, {
    event,
    rtol: 1e-6,
    atol: 1e-8,
    maxSteps: 30000,
    maxStep: m.horizon / 64,
  })
  const time = s.times.at(-1)!
  const at = (t: number) => screen(plane(s.at(t)))
  const count = m.samples ?? Math.min(4800, Math.max(128, Math.ceil(90 * time)))
  // Dense output is quartic on every accepted step. A finer uniform
  // time grid alone undersamples fast turns and overdraws stationary ones.
  const knots = [...new Set([...s.times, ...samples(count, (k) => k * time)])].sort((a, b) => a - b)
  const times = [0],
    points = [at(0)]
  function trace(a: number, b: number, left: XY, right: XY, depth: number) {
    const t = (a + b) / 2,
      mid = at(t)
    if (Math.hypot(mid[0] - (left[0] + right[0]) / 2, mid[1] - (left[1] + right[1]) / 2) > 0.105) {
      if (depth === 12 || points.length > 180000) throw RangeError("Phase curve budget exceeded")
      trace(a, t, left, mid, depth + 1)
      trace(t, b, mid, right, depth + 1)
    } else {
      times.push(b)
      points.push(right)
    }
  }
  for (let i = 1; i < knots.length; i++)
    trace(knots[i - 1], knots[i], points.at(-1)!, at(knots[i]), 0)
  const index = (t: number) => {
    let l = 0,
      r = times.length
    while (r - l > 1) {
      const mid = (l + r) >>> 1
      if (times[mid] <= t) l = mid
      else r = mid
    }
    return l
  }
  return { time, at, points, index, anchor: drag?.slice() as XY | undefined }
}
const cache = new WeakMap<Live, ReturnType<typeof trajectory>>()
export function phasePortrait(m: Live, k: number, points: Record<string, XY> = {}): Primitive[] {
  const drag = m.handle && Object.hasOwn(points, m.handle) ? points[m.handle] : undefined
  let track = cache.get(m)
  if (!track || track.anchor?.[0] !== drag?.[0] || track.anchor?.[1] !== drag?.[1]) {
    track = trajectory(m, drag)
    cache.set(m, track)
  }
  const out: Primitive[] = [],
    { time, at, points: ps, index } = track
  const now = Math.min(time, clamp(k) * m.horizon)
  const head = at(now),
    color = m.color ?? "cyan"
  if (m.guide) out.push(path(ps, { color, opacity: 0.2, width: 1.2 }))
  if (now) {
    const end = index(now),
      trail = index(now - 0.085 * time),
      last = index(now - 0.012 * time)
    if (trail) out.push(path(ps.slice(0, trail + 1), { color, opacity: 0.66, width: 1.45 }))
    out.push(path([...ps.slice(trail, end + 1), head], { color, width: 2.15 }))
    if (end > last)
      out.push(path([...ps.slice(last, end + 1), head], { color: "amber", width: 2.8 }))
  }
  out.push(dotAt(head, { radius: 5, color: "amber", glow: true }))
  if (m.handle)
    out.push(dotAt(ps[0], { color: "coral", id: m.handle, draggable: true, radius: 5.2 }))
  return out
}
