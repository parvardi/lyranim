import {
  type XY,
  type Bounds,
  cis,
  arc,
  add,
  inside,
  sub,
  scale,
  mix,
  perp,
  unit,
  clamp,
  seq,
} from "../math.js"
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
type Series = {
  opts: Options
  range: XY
  points?: XY[]
  errors?: [XY, XY][]
  fn?: (x: number) => number
  sourceSpan: SourceSpan
  between?: string[]
}

export function compileAxis(source: string, vars: Vars, view: View = {}) {
  const polar = source.includes("\\begin{polaraxis}"),
    group = source.includes("\\begin{groupplot}")
  const { opts, body, offset, sourceSpan } = environment(
    source,
    polar ? "polaraxis" : group ? "groupplot" : "axis",
  )
  const num = (s: string) => pgfMath(s, vars)
  const g = options(opts.get("group style") ?? "")
  const [nx, ny] = (g.get("group size") ?? "1 by 1").split(/\s+by\s+/).map(Number)
  if (![nx, ny].every((n) => Number.isInteger(n) && n > 0 && n <= 8) || nx * ny > 16)
    throw Error("Invalid plot grid")
  const w = num(opts.get("width") ?? (polar ? "6" : "8")),
    h = num(opts.get("height") ?? (polar ? String(w) : "4"))
  const dx = w + num(g.get("horizontal sep") ?? "1cm"),
    dy = h + num(g.get("vertical sep") ?? "1cm")
  const width = w + (nx - 1) * dx,
    height = h + (ny - 1) * dy
  const z = view.scale ?? Math.min(756 / width, 378 / height)
  if (!(Math.min(w, h, dx, dy, z) > 0 && Number.isFinite(z))) throw Error("Invalid axis size")
  const origin: XY = view.origin ?? [478 - (width * z) / 2, 245 + (h - height / 2) * z]
  const items: Primitive[] = [],
    coordinates: Record<string, XY> = Object.create(null)
  const c = new Cursor(body)
  let pane = 0
  do {
    if (++pane > nx * ny) throw Error("Too many plots")
    if (group) c.expect("\\nextgroupplot")
    const local = group ? options(c.options(), new Map(), opts) : opts
    const left = origin[0] + z * dx * ((pane - 1) % nx),
      bottom = origin[1] + z * dy * Math.floor((pane - 1) / nx)
    const bounds: Bounds = [left, left + w * z, bottom - h * z, bottom]
    const value = (key: string, def: number) => (local.has(key) ? num(local.get(key)!) : def)
    const marks = new Map<string, XY>()
    const series: Series[] = []
    while (c.skip().rest && !c.rest.startsWith("\\nextgroupplot")) {
      const start = offset + c.i
      if (c.eat("\\addlegendentry")) {
        c.group()
        c.eat(";")
        continue
      }
      if (c.eat("\\coordinate")) {
        const id = c.group("(")
        c.expect("at")
        marks.set(id, tikzCoordinate(c.group("(").replace(/^axis cs:\s*/, ""), {}, vars))
        c.expect(";")
        continue
      }
      c.expect("\\addplot")
      c.eat("+")
      const o = options(c.options())
      const range = domain(
        o.get("domain") ?? local.get("domain") ?? (polar ? "0:360" : "-5:5"),
        vars,
      )
      const s: Series = { opts: o, range, sourceSpan: { start, end: start } }
      if (c.eat("coordinates")) {
        s.points = []
        s.errors = []
        const list = new Cursor(c.group())
        const point = () => tikzCoordinate(list.group("("), {}, vars)
        while (list.skip().rest) {
          s.points.push(point())
          if (list.eat("+-")) {
            const err = point()
            s.errors.push([err, err])
          } else {
            const plus: XY = list.eat("+") ? point() : [0, 0],
              minus: XY = list.eat("-") ? point() : [0, 0]
            s.errors.push([minus, plus])
          }
        }
      } else if (c.eat("fill")) {
        c.expect("between")
        s.between = options(c.options())
          .get("of")
          ?.split(/\s+and\s+/)
        if (s.between?.length !== 2) throw Error("Expected two plot names")
      } else {
        const expr = c.group()
        s.fn = (x) => {
          try {
            return pgfMath(expr, { ...vars, x })
          } catch (e) {
            if (String(e).includes("Invalid PGF")) return NaN
            throw e
          }
        }
      }
      c.expect(";")
      s.sourceSpan.end = offset + c.i
      if (series.push(s) > 128) throw Error("Too many series")
    }
    const scan = series
      .flatMap(
        (d) =>
          d.points ??
          (d.fn
            ? seq(101, (i) => {
                const x = d.range[0] + (i * (d.range[1] - d.range[0])) / 100
                return [x, d.fn!(x)] as XY
              })
            : []),
      )
      .filter((q) => q.every(Number.isFinite))
    if (!scan.length || scan.length > 50000) throw Error("Missing or excessive plot data")
    const axis = (key: string, j: number) => {
      const v = scan.map((p) => p[j]),
        min = Math.min(...v),
        max = Math.max(...v)
      const step = value(key + "tick distance", max - min > 10 ? Math.ceil((max - min) / 8) : 1)
      const d = min === max ? 1 : 0
      return {
        range: [value(key + "min", polar ? 0 : min - d), value(key + "max", max + d)] as XY,
        step,
      }
    }
    const axes = new Axes(axis("x", 0), axis("y", 1), {
      x: left,
      y: bounds[2],
      width: w * z,
      height: h * z,
    })
    const center: XY = [left + (w * z) / 2, bottom - (h * z) / 2],
      r = (z * Math.min(w, h)) / 2
    const project = polar
      ? ([a, y]: XY) => add(center, cis(-degrees(a), r * axes.y.project(y)))
      : axes.point
    if (!local.has("hide axis")) {
      if (polar) {
        for (const f of [0.5, 1])
          items.push(
            path(arc(center, r * f), { color: "muted", width: 1, sourceSpan, closed: true }),
          )
        for (let j = 0; j < 4; j++) {
          const v = cis((-Math.PI * j) / 4, r)
          items.push(
            path([sub(center, v), add(center, v)], { color: "major", sourceSpan, width: 1 }),
          )
        }
        for (let j = 0; j < 4; j++)
          items.push(
            tex(j * 90 + "^\\circ", add(center, cis((-Math.PI * j) / 2, r + 25)), {
              size: 17,
              sourceSpan,
            }),
          )
      } else
        items.push(
          ...axes
            .grid(true, local.has("grid") ? 2 : 1)
            .filter((p) => p.kind !== "path" || local.has("grid") || p.arrow)
            .map((p) => ({ ...p, sourceSpan })),
        )
    }
    for (const [key, at] of [
      ["xlabel", [bounds[1] + 24, bottom + 31]],
      ["ylabel", [left - 20, bounds[2] - 27]],
      ["title", [center[0], bounds[2] - 30]],
    ] as const)
      if (local.has(key))
        items.push(tex(math(local.get(key)!), [...at], { size: 22, sourceSpan, prefer: "avoid" }))
    for (const [key, p] of marks) {
      const q = project(p)
      coordinates[key] = [(q[0] - origin[0]) / z, (origin[1] - q[1]) / z]
    }
    const named = new Map<string, XY[][]>()
    for (const [i, d] of series.entries()) {
      const o = d.opts,
        style = pathStyle(o)
      const color = (
        style.color === "ink" ? ["cyan", "amber", "coral", "emerald"][i % 4] : style.color
      ) as Color
      const ink = {
        ...style,
        width: Math.max(2.5, style.width ?? 0),
        color,
        sourceSpan: d.sourceSpan,
      }
      if (d.between) {
        const [a, b] = d.between.map((id) => named.get(id))
        if (!a || !b || polar) throw Error("Unknown or non-Cartesian band")
        for (const points of bands(a, b))
          items.push(
            path(points, {
              closed: true,
              width: 0,
              fill: ink.fill ?? color,
              fillOpacity: o.has("fill opacity") ? ink.fillOpacity : 0.22,
              sourceSpan: d.sourceSpan,
            }),
          )
        continue
      }
      let runs: XY[][]
      if (d.points) {
        const p = d.points.map(project)
        runs = [p]
        const segment = (a: XY, b: XY) => {
          const pts = clipSegment(a, b, bounds)
          if (pts.length) items.push(path(pts, ink))
        }
        if (!o.has("only marks") && o.get("draw") !== "none") {
          if (o.has("smooth") && p.length > 1) items.push(path(catmullRom(p), ink))
          else for (let j = 1; j < p.length; j++) segment(p[j - 1], p[j])
        }
        p.forEach((at, j) => {
          if (!inside(at, bounds)) return
          if (o.get("mark") !== "none")
            items.push(dotAt(at, { color, radius: 4, sourceSpan: d.sourceSpan }))
          for (let k = 0; k < 2; k++) {
            const axis = k ? "y" : "x"
            const dir = o.get(axis + " dir") ?? o.get("error bars/" + axis + " dir") ?? "both"
            const cap: XY = k ? [5, 0] : [0, 5]
            for (const s of [-1, 1]) {
              const err = d.errors![j][s === 1 ? 1 : 0][k]
              if (!err || !(dir === "both" || dir === (s === 1 ? "plus" : "minus"))) continue
              const end = project(add(d.points![j], k ? [0, s * err] : [s * err, 0]))
              segment(at, end)
              segment(sub(end, cap), add(end, cap))
            }
          }
        })
      } else {
        const seeds = Number(o.get("samples") ?? local.get("samples") ?? 32)
        runs = parametric((x) => project([x, d.fn!(x)]), d.range, {
          bounds,
          tolerance: 0.15,
          seeds,
        })
        if (o.get("draw") !== "none") for (const run of runs) items.push(path(run, ink))
      }
      const name = o.get("name path") ?? o.get("name path global")
      if (name) named.set(name, runs)
      if (items.length > 12000) throw Error("Too many plot items")
    }
  } while (group && c.skip().rest)
  if (c.skip().rest) throw Error("Unexpected group plot")
  return { items, coordinates, origin, scale: z }
}

// Pair runs by x. Clip to the common domain before closing polygons so
// gaps at poles stay empty even when the two curves use different meshes.
function bands(a: XY[][], b: XY[][]) {
  const result: XY[][] = []
  let work = 100000
  for (const u of a)
    for (const v of b) {
      if ((work -= u.length + v.length) < 0) throw Error("Excessive fill")
      const l = Math.max(u[0][0], v[0][0]),
        r = Math.min(u.at(-1)![0], v.at(-1)![0])
      if (!(l < r)) continue
      const clip = (p: XY[]) => {
        const pts: XY[] = []
        for (let i = 1; i < p.length; i++) {
          const [a, b] = [p[i - 1], p[i]]
          if (b[0] <= a[0]) throw Error("Expected increasing x")
          if (b[0] <= l || a[0] >= r) continue
          if (!pts.length) pts.push(mix(a, b, clamp((l - a[0]) / (b[0] - a[0]))))
          pts.push(mix(a, b, clamp((r - a[0]) / (b[0] - a[0]))))
        }
        return pts
      }
      result.push([...clip(u), ...clip(v).reverse()])
    }
  return result
}
