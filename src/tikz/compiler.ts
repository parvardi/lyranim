import { type XY, add, sub, dist, scale, arc, norm, cis, TAU, finite } from "../math.js"
import {
  type Cubic,
  type Circle as CircleType,
  type Line,
  Circle,
  lineCubic,
  bend,
  flattenCubics,
  ArcLengthLUT,
} from "../geometry/index.js"
import { type Primitive, type Path, type SourceSpan, tex, text, path, dotAt } from "../tape.js"
import {
  Cursor,
  type Options,
  type Transform,
  type Vars,
  identity,
  vector,
  transform,
  split,
  options,
  pgfMath,
  tikzCoordinate,
  degrees,
  unwrap,
} from "./syntax.js"
import { pathStyle, pathIntersections, parts, decorate } from "./paths.js"

export type TikzOptions = {
  title?: string
  origin?: XY
  scale?: number
  draggable?: boolean
  animate?: boolean
  duration?: number
  start?: number
  params?: Vars
  points?: Record<string, XY>
}
type Scope = { styles: Map<string, string>; matrix: Transform; style: Options }
function scoped(parent: Scope, list: string, coords: Record<string, XY>, vars: Vars): Scope {
  const styles = new Map(parent.styles),
    local = options(list, styles)
  return {
    styles,
    matrix: transform(local, parent.matrix, coords, vars),
    style: new Map([...parent.style, ...local]),
  }
}
function bindings(values: string) {
  const list = split(values)
  const out: string[] = []
  for (let i = 0; i < list.length; i++) {
    const v = list[i]
    if (v !== "...") {
      out.push(v)
      continue
    }
    const a = Number(out.at(-1)),
      b = Number(list[++i]),
      step = out.length > 1 ? a - Number(out.at(-2)) : Math.sign(b - a)
    if (!Number.isFinite(a + b + step) || !step || (b - a) / step < 0 || (b - a) / step > 2048)
      throw Error("Invalid foreach range")
    for (let j = 1; j <= (b - a) / step + 1e-10; j++) out.push(String(a + j * step))
  }
  return out
}
function normal(o: Options): XY | undefined {
  const key = [...o.keys()].find((s) => /^(above|below|left|right)\b/.test(s))
  if (key)
    return [
      key.includes("left") ? -1 : key.includes("right") ? 1 : 0,
      key.includes("above") ? -1 : key.includes("below") ? 1 : 0,
    ]
}
function identifier(s: string) {
  return /^[a-zA-Z][\w-]{0,79}$/.test(s) ? s : "pt-" + s.replace(/[^a-zA-Z0-9-]/g, "-").slice(0, 70)
}
export function picture(
  source: string,
  config: TikzOptions,
  vars: Vars,
  styles: Map<string, string>,
) {
  const coords: Record<string, XY> = Object.create(null),
    handles = new Map<string, XY>()
  const named = new Map<string, (CircleType | Line)[]>()
  const items: Primitive[] = [],
    decorators = new Map<Path, Options>(),
    nodes = new Set<string>()
  const term = (s: string) => pgfMath(s, vars)
  let budget = 12000,
    vertices = 0
  function makeNode(
    at: XY,
    body: string,
    o: Options,
    sourceSpan: SourceSpan,
    name = "",
    pin = false,
  ) {
    if (name) {
      coords[name] = at
      nodes.add(identifier(name))
    }
    if (!body) return
    const isMath = body.startsWith("$") && body.endsWith("$")
    const value = isMath ? body.slice(1, -1) : body
    const direction = normal(o)
    const item = (isMath ? tex : text)(value, at, {
      sourceSpan,
      color: pathStyle(o, "node").color,
      size: o.has("small") ? 18 : 24,
      id: name ? identifier(name) : undefined,
      prefer: direction ? "auto" : name || pin ? undefined : "avoid",
      normal: direction,
      gap: direction ? 14 : 5,
    })
    items.push(item)
  }
  function statement(kind: string, body: string, scope: Scope, sourceSpan: SourceSpan) {
    const c = new Cursor(body),
      { styles, matrix } = scope
    const o = options(c.options(), styles, scope.style)
    const p = (s: string) => tikzCoordinate(s, coords, vars, matrix)
    const name = () => (c.skip().rest.startsWith("(") ? c.group("(") : "")
    const style = (key: string) => {
      const def = styles.get("every " + key)
      return options(c.options(), styles, def ? options(def, styles, o) : o)
    }
    if (o.has("name intersections")) {
      const args = options(o.get("name intersections")!),
        names = args.get("of")?.split(/\s+and\s+/)
      const a = names && named.get(names[0]),
        b = names && named.get(names[1])
      if (!a || !b) throw Error("Unknown named path")
      const pts = pathIntersections(a, b)
      const ids = args.has("by")
        ? split(args.get("by")!)
        : pts.map((_, i) => (args.get("name") || "intersection") + "-" + (i + 1))
      if (ids.length > pts.length) throw Error("Intersection does not exist")
      ids.forEach((key, i) => (coords[key] = pts[i]))
      return
    }
    if (kind === "coordinate" || kind === "node") {
      const id = name()
      const attrs = style(kind)
      const raw = c.eat("at") ? c.group("(") : "0,0"
      let at = p(raw)
      if (kind === "coordinate") {
        if (!id) throw Error("Missing coordinate name")
        if (config.draggable !== false && !/[$!]|\|-|-\|/.test(raw) && /[,:]/.test(raw)) {
          const key = identifier(id),
            q = config.points?.[key]
          if (q && config.origin && config.scale)
            at = [
              (q[0] - config.origin[0]) / config.scale,
              (config.origin[1] - q[1]) / config.scale,
            ]
          handles.set(key, at)
        }
        coords[id] = at
        const v = attrs.get("label")
        if (v) {
          const [where, caption] = split(v, ":")
          makeNode(at, caption ?? where, options(caption ? where : "above"), sourceSpan)
        }
      } else makeNode(at, c.group(), attrs, sourceSpan, id)
      if (c.skip().rest) throw Error("Unexpected " + c.rest.slice(0, 32))
      return
    }
    let current = matrix.o,
      relative = matrix.o,
      lastName = "",
      startName = ""
    const point = () => {
      const plus = c.eat("++") ? 2 : c.eat("+") ? 1 : 0
      const spec = c.group("(")
      let q = p(spec)
      if (plus) q = add(relative, sub(q, matrix.o))
      if (plus !== 1) relative = q
      lastName = Object.hasOwn(coords, spec) ? identifier(spec) : ""
      return q
    }
    const attrs = pathStyle(o, kind)
    const paths: (CircleType | Line)[] = []
    const emit = (g: Path, circle?: CircleType) => {
      vertices += g.points.length
      if (vertices > 300000) throw Error("TikZ path budget exceeded")
      if (o.has("name path")) paths.push(...(circle ? [circle] : parts(g.points, g.closed)))
      if (attrs.width || attrs.fill) {
        items.push(g)
        if (o.has("decoration")) decorators.set(g, o)
      }
    }
    if (c.skip().rest.startsWith("node")) {
      c.expect("node")
      const attrs = style("node"),
        id = name()
      const q = c.eat("at") ? point() : matrix.o
      makeNode(q, c.group(), attrs, sourceSpan, id)
    }
    while (c.skip().rest) {
      current = point()
      startName = lastName
      const start = current,
        chain: Cubic[] = []
      let closed = false,
        curved = false
      const line = (q: XY) => {
        if (dist(q, current)) chain.push(lineCubic(current, q))
        current = q
      }
      while (c.skip().rest) {
        const join = c.take(/^(?:--|\|-|-\||to\b|edge\b|\.\.)/)
        if (join && c.eat("cycle")) {
          closed = true
          lastName = startName
          break
        }
        const edge = join === "to" || join === "edge" ? style("edge") : o
        let node: { body: string; style: Options; id: string } | undefined
        if (c.eat("node")) {
          const s = style("node"),
            id = name()
          if (!join) {
            makeNode(c.eat("at") ? point() : current, c.group(), s, sourceSpan, id)
            continue
          }
          node = { body: c.group(), style: s, id }
        }
        if (join) {
          const a = current
          if (join === "..") {
            c.expect("controls")
            const first = point(),
              second = c.eat("and") ? point() : first
            c.expect("..")
            current = point()
            chain.push([a, first, second, current])
            curved = true
          } else {
            const b = point()
            if (join === "|-") line([a[0], b[1]])
            if (join === "-|") line([b[0], a[1]])
            if (edge.has("bend left") || edge.has("bend right")) {
              const ang = edge.has("bend left")
                ? term(edge.get("bend left") || "30")
                : -term(edge.get("bend right") || "30")
              chain.push(bend(a, b, degrees(ang)))
              current = b
              curved = true
            } else line(b)
          }
          if (node && chain.length) {
            const lut = new ArcLengthLUT([chain.at(-1)!])
            makeNode(
              lut.pointAt(term(node.style.get("pos") ?? ".5")),
              node.body,
              node.style,
              sourceSpan,
              node.id,
            )
          }
        } else if (c.eat("coordinate")) {
          const id = name()
          if (!id) throw Error("Expected coordinate name")
          coords[id] = current
        } else if (c.eat("rectangle")) {
          const a = current,
            b = point()
          line([b[0], a[1]])
          line(b)
          line([a[0], b[1]])
          closed = true
        } else if (c.eat("circle") || c.eat("ellipse")) {
          const local = options(c.options())
          const raw = local.size
            ? [
                local.get("radius") ?? local.get("x radius"),
                local.get("radius") ?? local.get("y radius"),
              ]
            : c.group("(").split(/\s+and\s+/)
          const x = term(raw[0]!),
            y = term(raw[1] ?? raw[0]!)
          if (!(x > 0 && y > 0)) throw Error("Invalid radius")
          const rx = norm(scale(matrix.x, x)),
            ry = norm(scale(matrix.y, y))
          const pts = arc([0, 0], 1).map(([u, v]) => add(current, vector(matrix, [u * x, v * y])))
          emit(
            path(pts, { ...attrs, closed: true, sourceSpan }),
            Math.abs(rx - ry) < 1e-10 ? Circle(current, rx) : undefined,
          )
        } else if (c.eat("arc")) {
          const local = options(c.options())
          const args = local.size
            ? [local.get("start angle"), local.get("end angle"), local.get("radius")]
            : c.group("(").split(":")
          const a = degrees(term(args[0]!)),
            b = degrees(term(args[1]!)),
            r = term(args[2]!)
          const center = sub(current, vector(matrix, cis(a, r)))
          if (Math.abs(b - a) > TAU * 20) throw Error("Excessive arc")
          for (const v of arc([0, 0], r, a, b - a).slice(1)) line(add(center, vector(matrix, v)))
          relative = current
        } else if (c.skip().rest.startsWith("(") || c.rest.startsWith("+")) break
        else throw Error("Unsupported TikZ operation " + c.rest.slice(0, 32))
      }
      if (chain.length) {
        const back = o.has("<-")
        let g: Path
        if (curved) {
          if (closed && dist(current, start) > 0) line(start)
          const cubics = back ? chain.reverse().map((q) => q.slice().reverse() as Cubic) : chain
          g = {
            ...attrs,
            kind: "path",
            points: flattenCubics(cubics, 0.0018),
            cubics,
            closed,
            sourceSpan,
          }
        } else {
          const pts = [start, ...chain.map((c) => c[3])]
          g = path(back ? pts.reverse() : pts, { ...attrs, closed, sourceSpan })
        }
        if (!closed && (nodes.has(startName) || nodes.has(lastName))) {
          const [from, to] = back ? [lastName, startName] : [startName, lastName]
          g.dock = { from: from || undefined, to: to || undefined, pad: 8 }
        }
        emit(g)
      }
    }
    if (o.has("name path")) named.set(o.get("name path")!, paths)
  }
  function read(c: Cursor, scope: Scope, depth = 0, outer?: SourceSpan) {
    if (depth > 20) throw Error("TikZ nesting exceeded")
    while (c.skip().rest) {
      const start = c.i
      if (--budget < 0) throw Error("TikZ expansion budget exceeded")
      if (c.eat(";")) continue
      if (c.eat("\\end{scope}")) {
        if (!depth) throw Error("Unexpected scope end")
        return
      }
      if (c.eat("\\begin{scope}")) {
        read(c, scoped(scope, c.options(), coords, vars), depth + 1, outer)
        continue
      }
      if (c.eat("\\tikzset")) {
        options(c.group(), scope.styles)
        continue
      }
      if (c.eat("\\foreach")) {
        const names = c
          .take(/^[\\\w/]+/)
          .split("/")
          .map((v) => v.replace(/^\\/, ""))
        if (!names.every((n) => /^[a-zA-Z]+$/.test(n))) throw Error("Invalid foreach variables")
        c.expect("in")
        const values = bindings(c.group())
        const body = c.skip().rest.startsWith("{") ? c.group() : c.until(";") + ";"
        for (const val of values) {
          const row = split(val, "/")
          if (row.length !== names.length) throw Error("Unbalanced foreach bindings")
          const raw = body.replace(/\\([a-zA-Z]+)/g, (match, key) =>
            names.includes(key) ? unwrap(row[names.indexOf(key)]) : match,
          )
          read(
            new Cursor(raw),
            { ...scope, styles: new Map(scope.styles) },
            depth + 1,
            outer ?? { start, end: c.i },
          )
        }
        continue
      }
      const kind = c.take(/^\\(?:coordinate|node|draw|path|filldraw|fill)\b/).slice(1)
      if (!kind)
        throw Error("Unsupported TikZ command at " + start + " near " + c.rest.slice(0, 28))
      const body = c.until(";")
      try {
        statement(kind, body, scope, outer ?? { start, end: c.i })
      } catch (error) {
        throw Error("TikZ statement at " + (outer?.start ?? start) + " — " + String(error))
      }
    }
  }
  const c = new Cursor(source),
    tag = "\\begin{tikzpicture}"
  const pos = source.indexOf(tag)
  let list = ""
  if (pos >= 0) {
    const stop = source.indexOf("\\end{tikzpicture}", pos)
    if (stop < 0) throw Error("Missing end of tikzpicture")
    c.s = source.slice(0, stop)
    c.i = pos + tag.length
    list = c.options()
  }
  read(c, scoped({ styles, matrix: identity, style: new Map() }, list, coords, vars))
  for (const [id, at] of handles)
    if (!nodes.has(id))
      items.push(
        dotAt(at, {
          id,
          draggable: true,
          radius: 5.5,
          color: "amber",
          glow: true,
          sourceSpan: findCoordinate(source, id),
        }),
      )
  let left = Infinity,
    right = -Infinity,
    bottom = Infinity,
    top = -Infinity
  for (const p of items) {
    for (const [x, y] of p.kind === "path" ? p.points : "at" in p ? [p.at] : []) {
      left = Math.min(left, x)
      right = Math.max(right, x)
      bottom = Math.min(bottom, y)
      top = Math.max(top, y)
    }
  }
  if (!items.length && Object.keys(coords).length === 0) throw Error("Empty TikZ picture")
  if (!items.length) left = right = bottom = top = 0
  const zoom = config.scale ?? Math.min(160, 780 / (right - left || 1), 380 / (top - bottom || 1))
  const origin: XY = config.origin ?? [
    480 - ((left + right) * zoom) / 2,
    270 + ((top + bottom) * zoom) / 2,
  ]
  finite(zoom, ...origin)
  if (!(zoom > 0)) throw Error("Invalid TikZ scale")
  const screen = ([x, y]: XY): XY => [origin[0] + zoom * x, origin[1] - zoom * y]
  const rendered = items.map((p) => {
    if (p.kind === "path") {
      const g = {
        ...p,
        points: p.points.map(screen),
        cubics: p.cubics?.map((c) => c.map(screen) as Cubic),
      }
      return decorators.has(p) ? decorate(g, decorators.get(p)!) : g
    }
    return "at" in p ? { ...p, at: screen(p.at) } : p
  })
  return { items: rendered, coordinates: coords, origin, scale: zoom }
}
function findCoordinate(s: string, key: string) {
  const start = s.indexOf("(" + key + ")")
  if (start < 0) return undefined
  const end = s.indexOf(";", start)
  return {
    start: Math.max(0, s.lastIndexOf("\\coordinate", start)),
    end: end >= 0 ? end + 1 : s.length,
  }
}
