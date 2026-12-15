import { type XY, add, sub, dist, scale, dot, mix, clamp, lerp, norm, finite } from "./math.js"
import {
  type Primitive,
  type LyranimTapeV1,
  model,
  parseTape,
  path,
  dotAt,
  tex,
  label,
} from "./tape.js"
import { validPoint } from "./guards.js"
import type { Reactive } from "./models.js"

export type Meter = { target: number; tolerance?: number; at?: XY }
export type LocusSpec = {
  type: "locus"
  points: XY[]
  label?: string
  /** Without sampled values the meter measures distance to the origin. */
  meter?: Meter & { values?: number[] }
}
export type LocusOptions = Omit<LocusSpec, "type"> & {
  title?: string
  center?: XY
  scale?: number
  duration?: number
}

/** The status uses the unrounded measurement, independently of its display. */
export function InvariantMeter(
  value: number,
  { target, tolerance = 1e-6, at = [480, 490] }: Meter,
) {
  finite(value, target, tolerance)
  if (tolerance < 0 || !validPoint(at)) throw RangeError("Invalid meter")
  const ok = Math.abs(value - target) <= tolerance
  const number = (x: string) => x.replace(/e\+?(-?\d+)$/, "\\times10^{$1}")
  return tex(
    number(value.toFixed(4)) +
      "\\quad |\\Delta|" +
      (ok ? "\\le " : ">") +
      number(String(tolerance)),
    at,
    { size: 30, color: ok ? "emerald" : "coral" },
  )
}

/** Project a drag onto the ordered sample chain. Earlier segments win ties. */
export function traceParameter(m: LocusSpec & Reactive, point: XY) {
  const q = scale(sub(point, m.center), 1 / m.scale)
  q[1] *= -1
  let best = Infinity,
    result = 0
  for (let i = 1; i < m.points.length; i++) {
    const a = m.points[i - 1],
      b = m.points[i],
      v = sub(b, a)
    const u = clamp(dot(sub(q, a), v) / (dot(v, v) || 1))
    const d = dist(q, mix(a, b, u))
    if (d < best) {
      best = d
      result = (i - 1 + u) / (m.points.length - 1)
    }
  }
  return result
}

export function traceFrame(m: LocusSpec & Reactive, u: number): Primitive[] {
  const { points, meter, slider } = m
  const t = clamp(u) * (points.length - 1),
    i = Math.min(points.length - 2, Math.floor(t))
  const p = mix(points[i], points[i + 1], t - i)
  const screen = ([x, y]: XY) => add(m.center, scale([x, -y], m.scale))
  const trail = points.slice(0, i + 1).map(screen)
  const tip = screen(p)
  if (t > i) trail.push(tip)
  const items: Primitive[] = [path(points.map(screen), { color: "muted", dash: "5 7", width: 2 })]
  if (meter && !meter.values)
    items.push(path([m.center, tip], { color: "amber", width: 2, dash: "8 5" }))
  if (m.label)
    items.push(
      label(tip, m.label, { size: 27, gap: 14, color: "amber", normal: sub(tip, m.center) }),
    )
  if (trail.length > 1) items.push(path(trail, { color: "cyan", width: 4 }))
  items.push(
    dotAt(tip, {
      color: "amber",
      radius: 9,
      ...(slider ? { id: slider, draggable: true, constrained: true } : {}),
    }),
  )
  if (meter) {
    const a = meter.values
    items.push(InvariantMeter(a ? lerp(a[i], a[i + 1], t - i) : norm(p), meter))
  }
  return items
}

/** Self-contained equivalent of an inline <locus> in a lyranim-player. */
export function Locus({
  title = "Locus",
  center = [480, 240],
  scale = 150,
  duration = 6,
  points,
  meter,
  label,
}: LocusOptions): LyranimTapeV1 {
  return parseTape({
    version: 1,
    title,
    duration,
    sliders: [{ name: "u", min: 0, max: 1, step: 0.01, value: 0 }],
    blocks: [
      {
        id: "locus",
        height: 540,
        start: 0,
        items: [
          model({
            type: "locus",
            points,
            center,
            scale,
            slider: "u",
            timing: { start: 0, duration, ease: "linear" },
            ...(label !== undefined ? { label } : {}),
            ...(meter !== undefined ? { meter } : {}),
          }),
        ],
      },
    ],
  })
}
