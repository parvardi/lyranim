import { type XY, type XYZ, add, sub, scale, mix, clamp, lerp, seq, dist, unit } from "./math.js"
import { type Primitive, type Color, tex, path, dotAt, ring, label } from "./tape.js"
import {
  olympiadTriangle,
  eulerLine,
  radicalCenter,
  radicalAxis,
  circleInversion,
  Circle,
  cyclicPolygon,
  dragVertex,
  Line,
  lineIntersection,
} from "./geometry/index.js"
import type { Reactive } from "./models.js"

export type Constructive =
  | {
      type: "olympiad"
      construction: "euler" | "symmedian" | "radical" | "inversion" | "cyclic" | "convex"
      handle?: string
    }
  | { type: "inequality"; samples: XYZ[] }
  | { type: "lattice"; modulus: number }

export function constructiveFrame(
  m: Reactive & Constructive,
  k: number,
  points: Record<string, XY>,
): Primitive[] {
  const { center: c, scale: s } = m
  const xy = (x: number, y: number): XY => [c[0] + s * x, c[1] - s * y]
  const out: Primitive[] = []
  const u = clamp(k)
  if (m.type === "inequality") {
    // Piecewise linear interpolation preserves the ordering at every x.
    const v = m.samples,
      low = v.map(([x, y]) => xy(x, y)),
      high = v.map(([x, , y]) => xy(x, y))
    const x = lerp(v[0][0], v.at(-1)![0], u)
    let i = 1
    while (i < v.length - 1 && v[i][0] < x) i++
    const t = (x - v[i - 1][0]) / (v[i][0] - v[i - 1][0])
    const a = mix(low[i - 1], low[i], t),
      b = mix(high[i - 1], high[i], t)
    return [
      path([...low, ...high.slice().reverse()], {
        closed: true,
        width: 0,
        fill: "emerald",
        fillOpacity: 0.16,
      }),
      path(low, { color: "cyan", dash: "9 5", width: 3 }),
      path(high, { color: "amber", width: 3 }),
      path([a, b], { color: "emerald", width: 4 }),
      dotAt(a, { color: "cyan" }),
      dotAt(b, { color: "amber" }),
    ]
  }
  if (m.type === "lattice") {
    const n = m.modulus,
      r = Math.round((n - 1) * u)
    const ds = seq(n, (i) => i + 1).filter((d) => n % d === 0)
    const levels: number[][] = [],
      rank = new Map<number, number>()
    for (const d of ds) {
      const h = Math.max(-1, ...ds.filter((q) => q < d && d % q === 0).map((q) => rank.get(q)!)) + 1
      rank.set(d, h)
      ;(levels[h] ??= []).push(d)
    }
    const pos = (d: number) => {
      const h = rank.get(d)!,
        row = levels[h]
      return xy(2 * row.indexOf(d) - row.length + 1, h - (levels.length - 1) / 2)
    }
    for (const d of ds) {
      const a = pos(d),
        color = r % d ? "muted" : "amber"
      for (const q of levels[rank.get(d)! - 1] ?? [])
        if (d % q === 0) {
          const b = pos(q),
            v = scale(unit(sub(b, a)), 21)
          out.push(path([add(a, v), sub(b, v)], { color, width: r % d ? 1.5 : 3 }))
        }
      out.push(tex(String(d), a, { size: 23, color }))
    }
    out.push(
      tex(
        "\\gcd(" + n + "," + r + ")=" + ds.filter((d) => r % d === 0).at(-1),
        xy(0, (levels.length - 1) / 2 + 0.9),
        { size: 24, color: "cyan" },
      ),
    )
    return out
  }
  const { construction: mode, handle } = m
  const marker = (p: XY, name: string, color: Color = "cyan", drag = false) => {
    out.push(
      dotAt(p, {
        color,
        radius: drag ? 8 : 5,
        ...(drag && handle ? { id: handle, draggable: true, constrained: true } : {}),
      }),
      label(p, name, { normal: sub(p, c), color, gap: 12, size: 20 }),
    )
  }
  const circle = (p: Circle, color: Color) =>
    out.push(ring(p.center, p.radius, { width: 2, color }))
  const guide = (p: XY, q: XY, color: Color = "muted") =>
    out.push(path([p, q], { color, dash: "6 5", width: 2 }))
  const moving = handle ? points[handle] : undefined
  if (mode === "cyclic" || mode === "convex") {
    const disk = Circle(c, s),
      v = cyclicPolygon(disk, [-1.9 + 0.9 * u, 0.07, 1.22, 2.82])
    const q = moving ? dragVertex(v, 0, moving, mode, disk, 0.28) : v
    if (mode === "cyclic") circle(disk, "muted")
    out.push(path(q, { closed: true, color: "cyan", width: 3 }))
    guide(q[0], q[2], "amber")
    guide(q[1], q[3], "amber")
    q.forEach((p, i) => marker(p, "ABCD"[i], "cyan", !i))
  } else if (mode === "radical") {
    const circles: [Circle, Circle, Circle] = [
      Circle(xy(-0.45, -0.25), s * (0.47 + 0.21 * u)),
      Circle(xy(0.45, -0.25), s * 0.58),
      Circle(xy(0, 0.42), s * 0.52),
    ]
    const p = radicalCenter(...circles)
    circles.forEach((q, i) => {
      circle(q, (["cyan", "violet", "emerald"] as Color[])[i])
      const line = radicalAxis(q, circles[(i + 1) % 3])
      const v = scale(unit(sub(line.b, line.a)), s * 0.79)
      guide(sub(p, v), add(p, v))
    })
    marker(p, "R", "amber")
  } else if (mode === "inversion") {
    const disk = Circle(c, s * 0.72),
      p = xy(0.43 + 0.69 * u, 0.26),
      q = circleInversion(p, disk) as XY
    circle(disk, "cyan")
    guide(c, dist(c, p) > dist(c, q) ? p : q)
    marker(c, "O", "muted")
    marker(p, "P", "amber")
    marker(q, "P'", "emerald")
  } else {
    const a = xy(-0.64 + u * 0.88, 0.93),
      b = xy(-0.9, -0.54),
      d = xy(0.94, -0.54)
    const { O, G, H, K, circumcircle } = olympiadTriangle(a, b, d)
    circle(circumcircle, "muted")
    out.push(path([a, b, d], { closed: true, color: "cyan", width: 3 }))
    if (mode === "euler") {
      const l = eulerLine(a, b, d),
        v = scale(unit(sub(l.b, l.a)), 0.26 * s)
      guide(sub(O, v), add(H, v), "amber")
      marker(O, "O", "amber")
      marker(G, "G", "ink")
      marker(H, "H", "emerald")
    } else {
      const v = [a, b, d]
      v.forEach((p, i) =>
        guide(p, lineIntersection(Line(p, K), Line(v[(i + 1) % 3], v[(i + 2) % 3]))!, "amber"),
      )
      marker(K, "K", "amber")
    }
    marker(a, "A")
    marker(b, "B")
    marker(d, "C")
  }
  return out
}
