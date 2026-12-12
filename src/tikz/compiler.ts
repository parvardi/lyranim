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
import {
  type Primitive,
  type ColorField,
  type Path,
  type SourceSpan,
  tex,
  text,
  path,
  dotAt,
} from "../tape.js"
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
  const colors = new Map(
    [...source.matchAll(/\\definecolor\s*\{([\w-]+)\}\s*\{HTML\}\s*\{([\da-f]{6})\}/gi)].map(
      (m) => [m[1], "#" + m[2]],
    ),
  )
  const fields: ColorField[] = []
  let pixels = false
  const attrsFor = (o: Options, kind: string) => {
    const map = new Map<string, string>()
    for (const [key, v] of o) map.set(colors.get(key) ?? key, colors.get(v) ?? v)
    const p = pathStyle(map, kind)
    if (pixels && p.width && map.has("line width"))
      p.width = (pgfMath(map.get("line width")!) * 96) / 2.54
    return p
  }
  const coords: Record<string, XY> = Object.create(null),
    handles = new Map<string, { at: XY; sourceSpan: SourceSpan }>()
  const named = new Map<string, (CircleType | Line)[]>()
  const items: Primitive[] = [],
    decorators = new Map<Path, Options>(),
    nodes = new Set<string>()
  const term = (s: string) => pgfMath(s, vars)
  let budget = 12000,
    expanded = 4000000,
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
    const value = isMath
      ? body
          .slice(1, -1)
          .replace(/^\\displaystyle\s+/, "")
          .replace(/\\textcolor\{([\w-]+)\}/g, (s, key) =>
            colors.has(key) ? "\\textcolor{" + colors.get(key) + "}" : s,
          )
      : body
          .replace(/^(?:\\(?:rmfamily|ttfamily|sffamily|bfseries)\s*)+/, "")
          .replace(/\\textbackslash\{\}/g, "\\")
          .replace(/\\textasciitilde\{\}/g, "~")
          .replace(/\\textasciicircum\{\}/g, "^")
          .replace(/\\([&$#%_{}])/g, "$1")
    const direction = normal(o)
    const item = (isMath ? tex : text)(value, at, {
      sourceSpan,
      color: attrsFor(o, "node").color,
      size:
        pixels && o.has("scale") ? (term(o.get("scale")!) * 960) / 72.27 : o.has("small") ? 18 : 24,
      opacity: term(o.get("opacity") ?? "1"),
      family: body.startsWith("\\rmfamily")
        ? "serif"
        : body.startsWith("\\ttfamily")
          ? "mono"
          : undefined,
      weight: body.includes("\\bfseries") ? 700 : undefined,
      align: o.get("anchor") === "west" ? "left" : o.get("anchor") === "east" ? "right" : undefined,
      id: name ? identifier(name) : undefined,
      prefer: direction ? "auto" : name || pin || pixels ? undefined : "avoid",
      normal: direction,
      gap: direction ? 14 : 5,
    })
    items.push(item)
  }
  function statement(kind: string, body: string, scope: Scope, sourceSpan: SourceSpan) {
    const c = new Cursor(body),
      { styles } = scope
    const defaults = styles.get(
      "every " + (kind === "node" || kind === "coordinate" ? kind : "path"),
    )
    const local = options(c.options(), styles, defaults ? options(defaults, styles) : undefined)
    const o = new Map([...scope.style, ...local])
    // Path transforms are local. A node scale affects its face, not its anchor.
    const matrix =
      kind === "node" || pixels ? scope.matrix : transform(local, scope.matrix, coords, vars)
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
      const attrs = options(c.options(), styles, o)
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
          handles.set(key, { at, sourceSpan })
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
    const attrs = attrsFor(o, kind)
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
          const length = (s: string) =>
            term(s) * (pixels && /(?:pt|bp|cm|px|in|mm)$/.test(s) ? 96 / 2.54 : 1)
          const x = length(raw[0]!),
            y = length(raw[1] ?? raw[0]!)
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
        if (
          !closed &&
          (nodes.has(startName) ||
            nodes.has(lastName) ||
            (g.arrow && (handles.has(startName) || handles.has(lastName))))
        ) {
          const [from, to] = back ? [lastName, startName] : [startName, lastName]
          g.dock = { from: from || undefined, to: to || undefined, pad: 8 }
        }
        emit(g)
      }
    }
    if (o.has("name path")) named.set(o.get("name path")!, paths)
  }
  // PGF horizontal RGB shadings remain sampled vector fields when the
  // publication picture is reimported. Parse the stops, never execute TeX.
  function shading(c: Cursor, scope: Scope, start: number) {
    const rows: string[][] = []
    let x = 0,
      y = 0,
      width = 0,
      end = 0
    while (c.eat("\\pgfdeclarehorizontalshading")) {
      const name = c.group(),
        h = (term(c.group()) * 96) / 2.54
      const row = c
        .group()
        .split(";")
        .map((stop) => {
          const match = /^\s*rgb\(([\d.]+bp)\)=\(([\d.]+),([\d.]+),([\d.]+)\)\s*$/.exec(stop)
          if (!match) throw Error("Invalid PGF color stop")
          width = (term(match[1]) * 96) / 2.54
          return (
            "#" +
            match
              .slice(2)
              .map((n) =>
                Math.round(term(n) * 255)
                  .toString(16)
                  .padStart(2, "0"),
              )
              .join("")
          )
        })
      if (rows.length >= 256 || row.length > 256) throw Error("PGF field budget exceeded")
      c.expect("\\pgftext")
      const where = /^left,top,at=\{\\pgfpointxy\{([-\d.]+)\}\{([-\d.]+)\}\}$/.exec(c.options())
      if (!where || c.group() !== "\\pgfuseshading{" + name + "}")
        throw Error("Unsupported shading placement")
      const q = tikzCoordinate(where[1] + "," + where[2], coords, vars, scope.matrix)
      if (!rows.length) {
        x = q[0]
        y = -q[1]
      }
      end = -q[1] + h
      rows.push(row)
    }
    if (rows.length === 1) rows.push(rows[0].slice())
    fields.push({
      kind: "field",
      at: [x, y],
      width,
      height: end - y,
      rows,
      opacity: term(scope.style.get("opacity") ?? "1"),
      sourceSpan: { start, end: c.i },
    })
  }
  function read(c: Cursor, scope: Scope, depth = 0, original = (i: number) => i, nested = false) {
    if (depth > 20) throw Error("TikZ nesting exceeded")
    while (c.skip().rest) {
      const start = c.i
      if (--budget < 0) throw Error("TikZ expansion budget exceeded")
      if (c.eat(";")) continue
      if (pixels && c.rest.startsWith("\\pgfdeclarehorizontalshading")) {
        shading(c, scope, start)
        continue
      }
      if (c.eat("\\useasboundingbox") || (pixels && c.eat("\\clip"))) {
        c.until(";")
        continue
      }
      if (pixels && c.eat("\\fill[lypaper] (0,0) rectangle (960,540);")) continue
      if (c.eat("\\end{scope}")) {
        if (!nested) throw Error("Unexpected scope end")
        return
      }
      if (c.eat("\\begin{scope}")) {
        read(c, scoped(scope, c.options(), coords, vars), depth + 1, original, true)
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
        const group = c.skip().rest.startsWith("{")
        const from = c.i + Number(group)
        const body = group ? c.group() : c.until(";") + ";"
        const base = c.s.indexOf(body, from)
        for (const val of values) {
          if (--budget < 0 || (expanded -= body.length) < 0)
            throw Error("TikZ expansion budget exceeded")
          const row = split(val, "/")
          if (row.length !== names.length) throw Error("Unbalanced foreach bindings")
          // Map statement boundaries back through each length-changing
          // substitution, including outer loops and trimmed group whitespace.
          let delta = 0
          const shifts = [[0, base]]
          const raw = body.replace(/\\([a-zA-Z]+)/g, (match, key, i) => {
            const slot = names.indexOf(key)
            if (slot < 0) return match
            const value = unwrap(row[slot])
            if ((expanded -= value.length) < 0) throw Error("TikZ expansion budget exceeded")
            delta += match.length - value.length
            shifts.push([i + match.length - delta, base + delta])
            return value
          })
          read(new Cursor(raw), { ...scope, styles: new Map(scope.styles) }, depth + 1, (pos) =>
            original(pos + shifts.findLast(([at]) => at <= pos)![1]),
          )
        }
        continue
      }
      const kind = c
        .take(/^\\(?:coordinate|node|draw|path|filldraw|fill|shadedraw|shade)\b/)
        .slice(1)
      if (!kind)
        throw Error("Unsupported TikZ command at " + start + " near " + c.rest.slice(0, 28))
      const body = c.until(";")
      try {
        statement(kind, body, scope, { start: original(start), end: original(c.i) })
      } catch (error) {
        throw Error("TikZ statement at " + original(start) + " — " + String(error))
      }
    }
    if (nested) throw Error("Missing scope end")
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
  const units = options(list)
  pixels = /^0?\.75bp$/.test(units.get("x") ?? "") && /^-0?\.75bp$/.test(units.get("y") ?? "")
  read(
    c,
    scoped(
      { styles, matrix: pixels ? { ...identity, y: [0, -1] } : identity, style: new Map() },
      list,
      coords,
      vars,
    ),
  )
  for (const [id, { at, sourceSpan }] of handles)
    if (!nodes.has(id))
      items.push(
        dotAt(at, {
          id,
          draggable: true,
          radius: 5.5,
          color: "amber",
          glow: true,
          sourceSpan,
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
  if (!items.length && !fields.length && !pixels && Object.keys(coords).length === 0)
    throw Error("Empty TikZ picture")
  if (!items.length) left = right = bottom = top = 0
  const zoom =
    config.scale ??
    (pixels ? 1 : Math.min(160, 780 / (right - left || 1), 380 / (top - bottom || 1)))
  const origin: XY =
    config.origin ??
    (pixels ? [0, 0] : [480 - ((left + right) * zoom) / 2, 270 + ((top + bottom) * zoom) / 2])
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
  return { items: rendered, coordinates: coords, origin, scale: zoom, fields }
}
