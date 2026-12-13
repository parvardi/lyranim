import { type XY, add, sub, scale, mix, perp, unit, clamp, seq } from "../math.js"
import { type Primitive, type Color, type SourceSpan, path, tex, label, dotAt } from "../tape.js"
import { type Cubic, ArcLengthLUT, bend, catmullRom } from "../geometry/index.js"
import { Axes, parametric, clipSegment } from "../graphing/index.js"
import {
  Cursor,
  split,
  options,
  unwrap,
  degrees,
  pgfMath,
  tikzCoordinate,
  type Vars,
  type Options,
} from "./syntax.js"
import { pathStyle } from "./paths.js"

const math = (s: string) =>
  unwrap(s.trim())
    .replace(/^\$|\$$/g, "")
    .trim()
type View = { origin?: XY; scale?: number }
function environment(source: string, name: string) {
  const tag = "\\begin{" + name + "}",
    close = "\\end{" + name + "}"
  const start = source.indexOf(tag),
    stop = source.indexOf(close, start)
  if (start < 0 || stop < 0) throw Error("Incomplete " + name + " environment")
  const c = new Cursor(source.slice(start + tag.length, stop))
  const opts = options(c.options())
  const offset = start + tag.length + c.i
  return { opts, body: c.rest, offset, sourceSpan: { start, end: stop + close.length } }
}
function route(a: XY, b: XY, o: Options): XY[] | Cubic[] {
  const left = o.has("bend left") ? 1 : o.has("bend right") ? -1 : 0
  if (left)
    return [
      bend(a, b, -left * degrees(pgfMath(o.get(left > 0 ? "bend left" : "bend right") || "32"))),
    ]
  if (o.has("snake") || o.has("to path") || o.has("connecting")) {
    const mid = mix(a, b, 0.5),
      h = (b[1] - a[1]) * 0.48
    const side = (b[0] - a[0]) * 0.13,
      c = add(a, [side, h]),
      d = add(b, [-side, -h])
    const w = (b[0] - a[0]) * 0.16
    return [
      [a, c, add(c, [w, 0]), mid],
      [mid, add(d, [-w, 0]), d, b],
    ]
  }
  if (o.has("out") || o.has("in")) {
    const len = Math.hypot(...sub(b, a)) * 0.4
    const handle = (p: XY, key: string, def: string) => {
      const t = degrees(pgfMath(o.get(key) || def))
      return add(p, [len * Math.cos(t), -len * Math.sin(t)])
    }
    return [[a, handle(a, "out", "0"), handle(b, "in", "180"), b]]
  }
  return [a, b]
}
export function compileCD(source: string, view: View = {}) {
  const { opts, body, offset } = environment(source, "tikzcd")
  const rows = split(body, "\\\\")
    .filter(Boolean)
    .map((s) => split(s.replace(/^\s*\[[^\]]+\]/, ""), "&"))
  const cols = Math.max(...rows.map((r) => r.length))
  if (rows.length > 40 || cols > 40 || !rows.length) throw Error("Invalid diagram dimensions")
  const sep = (key: string, def: number) => {
    const val = opts.get(key)
    return val && /^[.\d]/.test(val) ? pgfMath(val) * 50 + 46 : def
  }
  const sx = view.scale ?? Math.min(sep("column sep", 235), 760 / Math.max(1, cols - 1))
  const sy = Math.min(sep("row sep", 175), 380 / Math.max(1, rows.length - 1))
  const center = view.origin ?? [480, 270]
  const coords: Record<string, XY> = Object.create(null),
    items: Primitive[] = []
  const arrows: {
    from: string
    to: string
    opts: Options
    caption: string
    swap: boolean
    sourceSpan: SourceSpan
  }[] = []
  let cursor = 0
  const name = (i: number, j: number) => "cd-" + (i + 1) + "-" + (j + 1)
  rows.forEach((row, i) =>
    row.forEach((cell, j) => {
      if (!cell) return
      const begin = body.indexOf(cell, cursor)
      cursor = begin + cell.length
      const id = name(i, j)
      const at = (coords[id] = add(center, [
        (j - (cols - 1) / 2) * sx,
        (i - (rows.length - 1) / 2) * sy,
      ]))
      const c = new Cursor(cell)
      let value = ""
      while (c.rest) {
        const ix = c.rest.search(/\\(?:arrow|ar)\b/)
        if (ix < 0) {
          value += c.rest
          break
        }
        value += c.rest.slice(0, ix)
        c.i += ix
        const start = offset + begin + c.i
        c.take(/^\\(?:arrow|ar)\b/)
        const args = split(c.options()),
          caption = args.find((s) => s.startsWith('"')) ?? ""
        const o = options(args.filter((q) => !q.startsWith('"')).join(","))
        const dir = args.find((q) => /^[lrud]+$/.test(q)) ?? ""
        let x = j,
          y = i
        for (const char of dir) {
          x += char === "l" ? -1 : char === "r" ? 1 : 0
          y += char === "d" ? 1 : char === "u" ? -1 : 0
        }
        let from = o.has("from") ? "cd-" + o.get("from") : id,
          to = o.has("to") ? "cd-" + o.get("to") : name(y, x)
        if (o.has("leftarrow") || o.has("<-")) [from, to] = [to, from]
        arrows.push({
          from,
          to,
          opts: o,
          caption: math(caption.match(/^"([\s\S]*)"/)?.[1] ?? ""),
          swap: o.has("swap") || caption.endsWith("'"),
          sourceSpan: { start, end: offset + begin + c.i },
        })
      }
      if (value.trim())
        items.push(
          tex(math(value), at, {
            size: Math.min(34, sx * 0.31),
            id,
            sourceSpan: { start: offset + begin, end: offset + begin + value.length },
          }),
        )
    }),
  )
  for (const { from, to, opts: o, caption, swap, sourceSpan } of arrows) {
    const a = coords[from],
      b = coords[to]
    if (!a || !b || a === b) throw Error("Invalid diagram arrow " + from + " → " + to)
    const shape = route(a, b, o),
      style = pathStyle(o)
    const g = path(shape, {
      ...style,
      arrow: o.has("no head") ? false : style.arrow || true,
      tip: style.tip ?? "stealth",
      dock: { from, to, pad: 9 },
      width: o.has("thick") ? 3 : 2.1,
      sourceSpan,
    })
    if (!o.has("phantom")) items.push(g)
    if (caption) {
      const lut = new ArcLengthLUT(g),
        t = clamp(pgfMath(o.get("pos") ?? ".5"), 0.02, 0.98)
      const normal = scale(
        perp(unit(sub(lut.pointAt(t + 0.01), lut.pointAt(t - 0.01)))),
        swap ? 1 : -1,
      )
      items.push(
        label(lut.pointAt(t), caption, {
          size: 21,
          gap: 8,
          normal,
          color: style.color === "ink" ? "cyan" : style.color,
          sourceSpan,
        }),
      )
    }
  }
  return { items, coordinates: coords, origin: center, scale: sx }
}
function domain(value: string, vars: Vars): XY {
  const numbers = split(value, ":").map((x) => pgfMath(x, vars))
  if (numbers.length !== 2 || numbers[0] >= numbers[1]) throw Error("Invalid plot domain")
  return numbers as XY
}
export function compileAxis(source: string, vars: Vars) {
  const { opts, body, offset, sourceSpan } = environment(source, "axis")
  const data: {
    opts: Options
    range: XY
    points?: XY[]
    fn?: (x: number) => number
    sourceSpan: SourceSpan
  }[] = []
  const c = new Cursor(body)
  const num = (k: string, d: number) => (opts.has(k) ? pgfMath(opts.get(k)!, vars) : d)
  while (c.skip().rest) {
    const start = offset + c.i
    if (c.eat("\\addlegendentry")) {
      c.group()
      c.eat(";")
      continue
    }
    c.expect("\\addplot")
    c.eat("+")
    const o = options(c.options())
    const range = domain(o.get("domain") ?? opts.get("domain") ?? "-5:5", vars)
    let points: XY[] | undefined, fn: ((x: number) => number) | undefined
    if (c.eat("coordinates")) {
      points = []
      const list = new Cursor(c.group())
      while (list.skip().rest) points.push(tikzCoordinate(list.group("("), {}, vars))
    } else {
      const expr = c.group()
      fn = (x) => {
        try {
          return pgfMath(expr, { ...vars, x })
        } catch (error) {
          if (String(error).includes("Invalid PGF")) return NaN
          throw error
        }
      }
    }
    c.expect(";")
    data.push({ opts: o, range, points, fn, sourceSpan: { start, end: offset + c.i } })
  }
  const scan = data
    .flatMap(
      (d) =>
        d.points ??
        seq(101, (i) => {
          const x = d.range[0] + (i * (d.range[1] - d.range[0])) / 100
          return [x, d.fn!(x)] as XY
        }),
    )
    .filter((q) => q.every(Number.isFinite))
  if (!scan.length || scan.length > 50000) throw Error("Missing or excessive plot data")
  const axis = (key: string, j: number) => {
    const v = scan.map((p) => p[j]),
      min = Math.min(...v),
      max = Math.max(...v)
    const step = opts.has(key + "tick distance")
      ? num(key + "tick distance", 1)
      : max - min > 10
        ? Math.ceil((max - min) / 8)
        : 1
    const d = min === max ? 1 : 0
    return { range: [num(key + "min", min - d), num(key + "max", max + d)] as XY, step }
  }
  const axes = new Axes(axis("x", 0), axis("y", 1), { x: 100, y: 56, width: 756, height: 378 })
  const items: Primitive[] = axes
    .grid(!opts.has("hide axis"), opts.has("grid") ? 2 : 1)
    .filter((p) => !opts.has("hide axis") && (p.kind !== "path" || opts.has("grid") || p.arrow))
    .map((p) => ({ ...p, sourceSpan }))
  for (const [key, at] of [
    ["xlabel", [880, 465]],
    ["ylabel", [80, 29]],
  ] as const)
    if (opts.has(key))
      items.push(tex(math(opts.get(key)!), [...at], { size: 22, sourceSpan, prefer: "avoid" }))
  for (const [i, d] of data.entries()) {
    const style = pathStyle(d.opts),
      color = (
        style.color === "ink" ? ["cyan", "amber", "coral", "emerald"][i % 4] : style.color
      ) as Color
    const bounds: [number, number, number, number] = [100, 856, 56, 434]
    const settings = {
      ...style,
      width: Math.max(2.5, style.width ?? 0),
      color,
      sourceSpan: d.sourceSpan,
    }
    if (d.points) {
      const p = d.points.map(axes.point)
      if (!d.opts.has("only marks")) {
        if (d.opts.has("smooth") && p.length > 1) items.push(path(catmullRom(p), settings))
        else
          for (let j = 1; j < p.length; j++) {
            const line = clipSegment(p[j - 1], p[j], bounds)
            if (line.length) items.push(path(line, settings))
          }
      }
      if (d.opts.get("mark") !== "none")
        for (const at of p)
          if (at[0] >= 100 && at[0] <= 856 && at[1] >= 56 && at[1] <= 434)
            items.push(dotAt(at, { color, radius: 4, sourceSpan: d.sourceSpan }))
    } else {
      const seeds = Number(d.opts.get("samples") ?? opts.get("samples") ?? 32)
      const runs = parametric((x) => axes.point([x, d.fn!(x)]), d.range, {
        bounds,
        tolerance: 0.15,
        seeds,
      })
      for (const run of runs) items.push(path(run, settings))
    }
  }
  return { items, coordinates: {}, origin: [480, 270] as XY, scale: 1 }
}
