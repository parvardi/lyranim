import {
  type XY,
  add,
  sub,
  scale,
  arc,
  unit,
  perp,
  dot,
  mix,
  norm,
  dist,
  cis,
  count,
} from "../math.js"
import { type Dock } from "../geometry/index.js"
import { type Path, path } from "../tape.js"
import { type Options, options, pgfMath } from "./syntax.js"
import { pathStyle, paint } from "./paths.js"
import { type Context, frame } from "./extension.js"

export function positionNode(
  o: Options,
  at: XY,
  coords: Record<string, XY>,
  sizes: Map<string, Dock>,
  name: string,
  emit: (p: Path) => void,
) {
  const size = pgfMath(o.get("minimum size") ?? "1cm")
  let w = o.has("minimum width") ? pgfMath(o.get("minimum width")!) : size
  let h = o.has("minimum height") ? pgfMath(o.get("minimum height")!) : size
  const round = o.has("state") || o.has("circle")
  const ring = round || o.has("draw")
  for (const [key, val] of o) {
    const relative = /^(?:(.+?)\s+)?of\s+([\w.-]+)$/.exec(val)
    if (!relative || !/^(above|below|left|right)\b/.test(key)) continue
    const p = coords[relative[2]],
      prev = sizes.get(relative[2])
    if (!p) throw Error("Unknown relative node")
    const [a, b] = (relative[1] || o.get("node distance") || "1cm")
      .split(/\s+and\s+/)
      .map((s) => pgfMath(s))
    const x = key.includes("left") ? -1 : key.includes("right") ? 1 : 0
    const y = key.includes("below") ? -1 : key.includes("above") ? 1 : 0
    const f = x && y && b === undefined ? Math.SQRT1_2 : 1
    const grid = o.has("on grid")
    at = add(p, [
      x * ((b ?? a) * f + (grid ? 0 : (w + (prev?.w ?? 0)) / 2)),
      y * (a * f + (grid ? 0 : (h + (prev?.h ?? 0)) / 2)),
    ])
    o.delete(key)
  }
  if (o.has("fit")) {
    const corners = Array.from(o.get("fit")!.matchAll(/\(([^)]+)\)/g), (m) => {
      const p = coords[m[1]],
        box = sizes.get(m[1])
      if (!p) throw Error("Unknown fitted node")
      return frame(p, (box?.w ?? 0) / 2, (box?.h ?? 0) / 2)
    }).flat()
    if (!corners.length || corners.length > 10000) throw Error("Invalid fit")
    const xs = corners.map((p) => p[0]),
      ys = corners.map((p) => p[1]),
      pad = pgfMath(o.get("inner sep") ?? "3.33pt")
    const l = Math.min(...xs),
      r = Math.max(...xs),
      u = Math.max(...ys),
      b = Math.min(...ys)
    at = [(l + r) / 2, (u + b) / 2]
    w = Math.max(w, r - l + 2 * pad)
    h = Math.max(h, u - b + 2 * pad)
  }
  const r = Math.max(w, h) / 2
  if (name && (ring || o.has("minimum size") || o.has("fit")))
    sizes.set(name, { at, w, h, radius: round ? r : undefined })
  if (ring) {
    const ink = pathStyle(o)
    emit(path(round ? arc(at, r) : frame(at, w / 2, h / 2), { ...ink, closed: true }))
    if (o.has("accepting")) emit(path(arc(at, 0.86 * r), { ...ink, fill: undefined, closed: true }))
    if (o.has("initial")) {
      const u: XY =
        o.get("initial where") === "above"
          ? [0, 1]
          : o.get("initial where") === "below"
            ? [0, -1]
            : o.get("initial where") === "right"
              ? [1, 0]
              : [-1, 0]
      emit(path([add(at, scale(u, r + 0.9)), add(at, scale(u, r))], { arrow: true }))
    }
  }
  return at
}

// Even/odd clipping of equally spaced hatch lines against any simple polygon.
export function hatch(p: Path, o: Options, emit: (p: Path) => void) {
  const pattern = o.get("pattern")!,
    color = paint(o.get("pattern color") || "ink")
  const dirs: Record<string, number[]> = {
    "north east lines": [1],
    "north west lines": [-1],
    "horizontal lines": [0],
    "vertical lines": [2],
    grid: [0, 2],
    crosshatch: [1, -1],
    dots: [0],
  }
  if (!Object.hasOwn(dirs, pattern)) throw Error("Unsupported hatch " + pattern)
  for (const dir of dirs[pattern]) {
    const u = cis((dir * Math.PI) / 4),
      v = perp(u),
      points = p.points
    const ys = points.map((q) => dot(q, v))
    const low = Math.min(...ys),
      high = Math.max(...ys)
    const step = Math.max(0.12, (high - low) / 128)
    if (points.length * 128 > 2e6) throw Error("Pattern too complex")
    for (let k = 1; k * step < high - low; k++) {
      const y = low + k * step,
        hits: number[] = []
      for (let i = 0; i < points.length; i++) {
        const j = (i + 1) % points.length
        if (ys[i] > y !== ys[j] > y)
          hits.push(dot(u, mix(points[i], points[j], (y - ys[i]) / (ys[j] - ys[i]))))
      }
      hits.sort((a, b) => a - b)
      const q = (x: number) => add(scale(u, x), scale(v, y))
      for (let i = 1; i < hits.length; i += 2) {
        if (pattern === "dots") {
          const n = Math.ceil((hits[i] - hits[i - 1]) / step)
          if (n) count(n, 256)
          for (let j = 1; j < n; j++)
            emit(
              path(arc(q(hits[i - 1] + step * j), 0.016, 0, Math.PI * 2, 8), {
                width: 0,
                fill: color,
                closed: true,
              }),
            )
        } else emit(path([q(hits[i - 1]), q(hits[i])], { width: 1, color }))
      }
    }
  }
}

// A circular loupe clips true line segments at the source boundary. Copy
// the visible fragments into the inset before drawing the two rims.
export function spy(d: Context) {
  const { c, num, at, emit } = d
  if (!c.eat("\\spy")) return
  const o = options(c.options(), new Map(), options(d.o.get("spy using outlines") ?? ""))
  c.expect("on")
  const from = at(c.group("("))
  c.expect("in")
  c.expect("node")
  const style = options(c.options(), new Map(), o)
  c.expect("at")
  const to = at(c.group("("))
  c.expect(";")
  const z = num(style.get("magnification") ?? "2")
  const r = num(style.get("size") ?? style.get("width") ?? "2cm") / 2
  if (!(z > 0 && r > 0)) throw Error("Invalid lens")
  const f = (p: XY) => add(to, scale(sub(p, from), z))
  const ink = d.items.slice()
  if (o.has("connect spies") && dist(to, from) > r + r / z) {
    const v = unit(sub(to, from))
    emit(path([add(from, scale(v, r / z)), sub(to, scale(v, r))], { color: "muted", dash: "4 5" }))
  }
  emit(path(arc(to, r), { closed: true, fill: "paper", width: 0 }))
  for (const g of ink) {
    if (g.kind === "path") {
      const p = g.closed ? [...g.points, g.points[0]] : g.points
      let run: XY[] = []
      const flush = () => {
        if (run.length > 1)
          emit(path(run, { color: g.color, width: (g.width ?? 2) * z, dash: g.dash }))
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
          h = Math.sqrt((r / z) ** 2 - dot(b, perp(u)) ** 2)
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
    } else if (g.kind === "dot" && dist(g.at, from) < r / z)
      emit({ ...g, at: f(g.at), id: undefined, draggable: false, radius: (g.radius ?? 4) * z })
  }
  for (const [center, radius] of [
    [from, r / z],
    [to, r],
  ] as const)
    emit(path(arc(center, radius), { closed: true, color: "cyan" }))
}
