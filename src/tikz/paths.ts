import {
  type XY,
  add,
  sub,
  dist,
  unit,
  perp,
  scale,
  dot,
  norm,
  seq,
  TAU,
  hexMix,
  angle,
  mod,
} from "../math.js"
import {
  type Circle,
  type Line,
  Segment,
  lineIntersection,
  circleIntersections,
  perpendicularFoot,
  ArcLengthLUT,
} from "../geometry/index.js"
import { type Path, type Color, resolve } from "../tape.js"
import { type Options, type Transform, localPoint, options, pgfMath } from "./syntax.js"
type Component = Circle | Line
export function parts(points: XY[], closed = false) {
  const p = closed ? [...points, points[0]] : points
  return p.slice(1).flatMap((q, i) => (dist(q, p[i]) > 1e-10 ? [Segment(p[i], q)] : []))
}
export function pathIntersections(a: Component[], b: Component[]) {
  return intersections(a, b)
}
export function intersections(a: Component[], b: Component[], order?: Transform) {
  function pair(a: Component, b: Component): XY[] {
    if (a.kind === "circle" && b.kind === "circle") return circleIntersections(a, b)
    if (a.kind !== "circle" && b.kind !== "circle") {
      const p = lineIntersection(a, b)
      return p ? [p] : []
    }
    const c = (a.kind === "circle" ? a : b) as Circle,
      l = (a.kind === "circle" ? b : a) as Line
    const p = perpendicularFoot(c.center, l),
      d = dist(c.center, p),
      r = c.radius,
      e = 16 * Number.EPSILON * Math.max(r, d, dist(l.a, l.b))
    if (d > r + e) return []
    const u = unit(sub(l.b, l.a))
    const v = scale(u, Math.sqrt(Math.max(0, (r - d) * (r + d))))
    const hits = d >= r - e ? [p] : [sub(p, v), add(p, v)]
    return hits.filter(
      (q) =>
        l.kind === "line" ||
        (dot(sub(q, l.a), u) >= -e && (l.kind === "ray" || dot(sub(q, l.b), u) <= e)),
    )
  }
  if (a.length * b.length > 2000000) throw Error("Intersection budget exceeded")
  const out: XY[] = []
  for (const l of a) {
    const hits: XY[] = []
    for (const m of b) for (const p of pair(l, m)) hits.push(p)
    if (order && hits.length > 1) {
      // Traverse each component in order. The start of a circle is on
      // its local positive x axis, even after a rotation or reflection.
      const key = (p: XY) => {
        if (l.kind !== "circle") return dot(sub(p, l.a), sub(l.b, l.a))
        const t = angle(localPoint({ ...order, o: l.center }, p))
        return Math.abs(t) < 32 * Number.EPSILON ? 0 : mod(t, TAU)
      }
      hits.sort((u, v) => key(u) - key(v))
    }
    for (const p of hits)
      if (!out.some((q) => dist(p, q) <= 32 * Number.EPSILON * Math.max(1, norm(p), norm(q))))
        out.push(p)
  }
  return out
}
const palette: Record<string, Color> = {
  red: "coral",
  brown: "#965636",
  orange: "amber",
  gold: "amber",
  yellow: "amber",
  lime: "emerald",
  green: "emerald",
  teal: "emerald",
  blue: "cyan",
  purple: "violet",
  magenta: "violet",
  pink: "coral",
  gray: "muted",
  grey: "muted",
  black: "ink",
  white: "paper",
  cyan: "cyan",
  coral: "coral",
  amber: "amber",
  emerald: "emerald",
  violet: "violet",
  ink: "ink",
  muted: "muted",
  paper: "paper",
}
export function paint(name: string): Color {
  const [base, fraction, other = "white"] = name.split("!")
  if (fraction !== undefined) {
    const a = paint(base),
      b = paint(other),
      k = pgfMath(fraction) / 100
    const blend = (t: "warm-monograph" | "obsidian-cinema") =>
      hexMix(resolve(t, b), resolve(t, a), k) as `#${string}`
    return { dark: blend("obsidian-cinema"), light: blend("warm-monograph") }
  }
  if (/^#[0-9a-f]{6}$/i.test(base)) return base as Color
  if (!Object.hasOwn(palette, base)) throw Error("Unknown TikZ color " + base)
  return palette[base]
}
export function pathStyle(o: Options, kind = "draw"): Omit<Path, "kind" | "points"> {
  let color: Color = "ink",
    width = 2.1
  for (const key of o.keys()) {
    if (Object.hasOwn(palette, key.split("!")[0]) || key.startsWith("#")) color = paint(key)
    if (["thick", "very thick", "ultra thick", "thin", "very thin"].includes(key))
      width = { thick: 2.8, "very thick": 3.6, "ultra thick": 4.6, thin: 1.4, "very thin": 0.9 }[
        key
      ]!
  }
  const value = o.get("text") || o.get("color") || o.get("draw")
  if (value && value !== "none") color = paint(value)
  const fill = o.get("ball color") ?? o.get("fill")
  if (o.has("line width")) {
    const n = o.get("line width")!
    width = pgfMath(n) * (/[a-z]/i.test(n) ? 68 : 1)
  }
  const keys = [...o]
    .map(([k, v]) => k + "=" + v)
    .join(",")
    .toLowerCase()
  const tip = keys.includes("hook")
    ? "hook"
    : keys.includes("twohead") || keys.includes("->>")
      ? "twohead"
      : keys.includes("mapsto") || keys.includes("|->")
        ? "mapsto"
        : keys.includes("stealth")
          ? "stealth"
          : "latex"
  const arrow = /(?:->|<-|[a-z]+rightarrow|mapsto|-\{?(?:stealth|latex))/.test(keys)
  return {
    color,
    width:
      kind === "shade" ||
      kind === "fill" ||
      o.get("draw") === "none" ||
      (kind === "path" && !o.has("draw"))
        ? 0
        : width,
    fill:
      fill === "none"
        ? undefined
        : fill
          ? paint(fill)
          : fill === "" || kind.includes("fill")
            ? color
            : undefined,
    ball: o.has("ball color") || undefined,
    fillOpacity: Math.min(
      1,
      pgfMath(o.get("fill opacity") ?? "1") /
        (o.has("draw opacity") ? Math.max(1e-12, pgfMath(o.get("draw opacity")!)) : 1),
    ),
    opacity: pgfMath(o.get("draw opacity") ?? o.get("opacity") ?? "1"),
    dash: o.has("dash pattern")
      ? o
          .get("dash pattern")!
          .split(/\s*(?:on|off)\s*/)
          .filter(Boolean)
          .map((n) => Math.round((pgfMath(n) * 96000) / 2.54) / 1000)
          .join(" ")
      : o.has("dotted")
        ? "1 5"
        : o.has("dashed")
          ? "7 6"
          : o.has("densely dashed")
            ? "5 3"
            : undefined,
    arrow: keys.includes("<->") ? "both" : arrow,
    tip: arrow ? tip : undefined,
  }
}
/** Screen-space decorators with fixed physical amplitude along any curve. */
export function decorate(g: Path, o: Options) {
  const style = options(o.get("decoration") ?? "")
  if (!style.size) return g
  const metric = new ArcLengthLUT(g),
    len = metric.length
  if (!len) return g
  const px = (key: string, def: number) =>
    style.has(key) ? (pgfMath(style.get(key)!) * 96) / 2.54 : def
  const flip = style.has("mirror") ? -1 : 1
  const amplitude = px("amplitude", 7) * flip
  // raise moves the decoration off the path on the brace side. With mirror
  // (an underbrace) it moves to the other side.
  const raise = px("raise", 0) * flip
  const cycles = Math.max(2, Math.round(len / Math.max(3, px("segment length", 15))))
  if (cycles > 4096) throw RangeError("Decoration budget exceeded")
  const brace = style.has("brace"),
    coil = style.has("coil")
  if (!brace && !coil && !style.has("zigzag") && !style.has("snake"))
    throw Error("Unknown decoration")
  const n = brace ? 160 : cycles * (coil || style.has("snake") ? 16 : 4)
  const points = seq(n + 1, (i) => {
    const t = i / n
    if ((!i || i === n) && !raise) return metric.pointAt(t)
    const tangent = sub(metric.pointAt(t + 0.5 / n), metric.pointAt(t - 0.5 / n))
    if (!norm(tangent)) return metric.pointAt(t)
    const x = unit(tangent),
      y = perp(x),
      a = t * cycles * TAU
    const d = Math.min(t, 1 - t),
      h = Math.min(0.18, Math.abs(amplitude) / len)
    const k = brace
      ? Math.sqrt(Math.min(1, d / (h || 1))) + 1 - Math.sqrt(Math.min(1, (0.5 - d) / (h || 1)))
      : coil
        ? (1 - Math.cos(a)) * 0.65
        : Math.sin(a)
    return add(
      metric.pointAt(t),
      add(scale(x, coil ? amplitude * Math.sin(a) : 0), scale(y, -amplitude * k - raise)),
    )
  })
  return { ...g, cubics: undefined, points }
}
