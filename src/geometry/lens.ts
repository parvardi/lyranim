import { type XY, add, sub, scale, perp, dot, unit, norm, dist, arc, mix, cross } from "../math.js"
import { path, type Primitive } from "../tape.js"

// Clip each stroke at the source rim, keeping disconnected pieces separate.
// This is shared by static TikZ spy pictures and live camera tracks.
export function magnify(
  ink: Primitive[],
  from: XY,
  to: XY,
  r: number,
  z: number,
  emit: (p: Primitive) => void,
  connect: boolean,
) {
  const f = (p: XY) => add(to, scale(sub(p, from), z))
  if (connect && dist(to, from) > r + r / z) {
    const v = unit(sub(to, from))
    emit(path([add(from, scale(v, r / z)), sub(to, scale(v, r))], { color: "muted", dash: "4 5" }))
  }
  emit(path(arc(to, r), { closed: true, fill: "paper", width: 0 }))
  const rim = arc(to, r)
  const fill = (pts: XY[], color: Primitive["color"], opacity?: number, fillOpacity?: number) => {
    // Convex clipping preserves opposite winding in compound paths. Keep
    // boundary segments fill-only to avoid a spurious stroke on the lens.
    let v = pts.map(f)
    if (v.some((p) => dist(p, to) > r)) {
      for (let i = 1; i < rim.length && v.length; i++) {
        const a = rim[i - 1],
          d = sub(rim[i], a),
          next: XY[] = []
        let p = v.at(-1)!,
          k = cross(d, sub(p, a))
        for (const q of v) {
          const l = cross(d, sub(q, a))
          if (k < 0 !== l < 0) next.push(mix(p, q, k / (k - l)))
          if (l >= 0) next.push(q)
          p = q
          k = l
        }
        v = next
      }
    }
    if (v.length >= 3)
      emit(path(v, { closed: true, fill: color ?? "ink", width: 0, opacity, fillOpacity }))
  }
  for (const g of ink) {
    if (g.kind === "path" && g.fill && g.closed) fill(g.points, g.fill, g.opacity, g.fillOpacity)
    if (g.kind === "path" && g.width !== 0 && g.points.length) {
      const width = (g.width ?? 2.5) * z
      if (width >= r * 2) continue
      const p = g.closed ? [...g.points, g.points[0]] : g.points
      let run: XY[] = []
      const flush = () => {
        if (run.length > 1)
          emit(
            path(run, {
              color: g.color,
              width,
              dash: g.dash,
              opacity: g.opacity,
            }),
          )
        run = []
      }
      for (let i = 1; i < p.length; i++) {
        const a = p[i - 1],
          v = sub(p[i], a),
          l = norm(v)
        if (!l) continue
        const u = unit(v),
          b = sub(from, a),
          t = dot(b, u),
          h = Math.sqrt(((r - width / 2) / z) ** 2 - dot(b, perp(u)) ** 2)
        const start = Math.max(0, t - h),
          end = Math.min(l, t + h)
        if (!(end > start)) {
          flush()
          continue
        }
        if (!run.length) run.push(f(add(a, scale(u, start))))
        run.push(f(add(a, scale(u, end))))
        if (end < l) flush()
      }
      flush()
    } else if (g.kind === "dot") {
      const d = dist(g.at, from),
        s = g.radius ?? 5
      if (d + s <= r / z)
        emit({ kind: "dot", color: g.color, opacity: g.opacity, at: f(g.at), radius: s * z })
      else if (d - s < r / z) fill(arc(g.at, s), g.color, g.opacity)
    }
  }
  for (const [center, radius] of [
    [from, r / z],
    [to, r],
  ] as const)
    emit(path(arc(center, radius), { closed: true, color: "cyan" }))
}
