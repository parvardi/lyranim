import {
  type XY,
  add,
  sub,
  dist,
  scale,
  arc,
  norm,
  cis,
  TAU,
  finite,
  dot,
  angle,
  mix,
} from "../math.js"
import {
  type Cubic,
  type Circle as CircleType,
  type Dock,
  dockPath,
  type Line,
  Circle,
  lineCubic,
  cubicAt,
  flattenCubics,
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
  elbow,
  localPoint,
  transform,
  split,
  options,
  pgfMath,
  tikzCoordinate,
  degrees,
  unwrap,
  xyz,
} from "./syntax.js"
import { positionNode, hatch } from "./diagrams.js"
import type { Dialect } from "./extension.js"
import { pathStyle, intersections, parts, decorate } from "./paths.js"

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
type Named = Record<string, { paths: (CircleType | Line)[]; matrix: Transform }>
type Scope = { styles: Map<string, string>; matrix: Transform; style: Options; named: Named }
function scoped(parent: Scope, list: string, coords: Record<string, XY>, vars: Vars): Scope {
  const styles = new Map(parent.styles),
    local = options(list, styles)
  return {
    styles,
    named: Object.create(parent.named),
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
// Node placement keys along a segment, as fractions of its parameter.
const placements: Record<string, string> = {
  midway: ".5",
  "near start": ".25",
  "near end": ".75",
  "very near start": ".125",
  "very near end": ".875",
  "at start": "0",
  "at end": "1",
}
function position(o: Options) {
  if (o.has("pos")) return o.get("pos")
  for (const k in placements) if (o.has(k)) return placements[k]
}
function identifier(s: string) {
  return /^[a-zA-Z][\w-]{0,79}$/.test(s) ? s : "pt-" + s.replace(/[^a-zA-Z0-9-]/g, "-").slice(0, 70)
}
export function picture(
  source: string,
  config: TikzOptions,
  vars: Vars,
  styles: Map<string, string>,
  dialect?: Dialect,
  wire?: typeof import("./circuits.js").dipole,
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
    for (const [key, v] of o) {
      if (/^\\[A-Za-z]+/.test(key)) throw Error("Unsupported style macro " + key)
      map.set(colors.get(key) ?? key, colors.get(v) ?? v)
    }
    const p = pathStyle(map, kind)
    if (pixels && p.width && map.has("line width"))
      p.width = (pgfMath(map.get("line width")!) * 96) / 2.54
    return p
  }
  const coords: Record<string, XY> = Object.create(null),
    handles = new Map<string, { at: XY; sourceSpan: SourceSpan }>()
  // Resolve names through enclosing scopes without copying long paths. The
  // root has no inherited keys, even for input names such as "constructor".
  const global: Named = Object.create(null)
  const items: Primitive[] = [],
    decorators = new Map<Path, Options>(),
    sizes = new Map<string, Dock>(),
    nodes = new Set<string>()
  const term = (s: string) => pgfMath(s, vars)
  let budget = 12000,
    expanded = 4000000,
    vertices = 0
  function output(sourceSpan: SourceSpan) {
    return (p: Primitive) => {
      if (p.kind === "path") vertices += p.points.length
      if (--budget < 0 || vertices > 300000) throw Error("TikZ expansion budget exceeded")
      items.push({ ...p, sourceSpan: p.sourceSpan ?? sourceSpan })
    }
  }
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
        pixels && o.has("scale")
          ? (term(o.get("scale")!) * 960) / 72.27
          : o.has("small")
            ? 18
            : o.get("font") === "\\Large"
              ? 32
              : o.get("font") === "\\large"
                ? 28
                : o.get("font") === "\\small"
                  ? 21
                  : 24,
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
      kind === "node" || kind === "coordinate" || pixels
        ? scope.matrix
        : transform(local, scope.matrix, coords, vars)
    const p = (s: string) => tikzCoordinate(s, coords, vars, matrix)
    const name = () => (c.skip().rest.startsWith("(") ? c.group("(") : "")
    const style = (key: string) => {
      const def = styles.get("every " + key)
      return options(c.options(), styles, def ? options(def, styles, o) : o)
    }
    if (o.has("name intersections")) {
      const args = options(o.get("name intersections")!),
        names = args.get("of")?.split(/\s+and\s+/)
      const order = args.get("sort by")
      if (names?.length !== 2 || (order !== undefined && !names.includes(order)))
        throw Error("Unknown named path")
      if (order === names[1]) names.reverse()
      const a = scope.named[names[0]],
        b = scope.named[names[1]]
      if (!a || !b) throw Error("Unknown named path")
      const pts = intersections(a.paths, b.paths, order ? a.matrix : undefined)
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
      // As for any node, PGF reads "at" in the enclosing frame and then
      // applies the option transformations without scale or rotation:
      // xshift=1cm is one canvas centimetre and a named shift is absolute.
      if (kind === "coordinate" && !pixels && local.size)
        at = transform(local, { o: at, x: [1, 0], y: [0, 1], b: scope.matrix.b }, coords, vars).o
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
      } else {
        if (!pixels) at = positionNode(attrs, at, coords, sizes, id, output(sourceSpan))
        makeNode(at, c.group(), attrs, sourceSpan, id)
      }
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
    const shared = o.has("name path global")
    const pathName = shared
      ? o.get("name path global")
      : (o.get("name path") ?? o.get("name path local"))
    const emit = (g: Path, circle?: CircleType, reversed = false, style = o) => {
      vertices += g.points.length
      if (vertices > 300000) throw Error("TikZ path budget exceeded")
      if (pathName)
        paths.push(
          ...(circle
            ? [circle]
            : parts(reversed ? g.points.slice().reverse() : g.points, g.closed)),
        )
      if (style.has("pattern")) {
        hatch(g, style, output(sourceSpan))
        if (!style.has("fill")) g.fill = undefined
      }
      if (g.width || g.fill) {
        items.push(g)
        if (style.has("decoration")) decorators.set(g, style)
      }
    }
    function stroke(
      chain: Cubic[],
      curved: boolean,
      closed: boolean,
      first: string,
      last: string,
      style: Options,
    ) {
      if (!chain.length) return
      const back = style.has("<-"),
        ink = style === o ? attrs : attrsFor(style, "draw")
      let g: Path
      if (curved) {
        const cubics = back ? chain.reverse().map((q) => q.slice().reverse() as Cubic) : chain
        g = {
          ...ink,
          kind: "path",
          points: flattenCubics(cubics, 0.0018),
          cubics,
          closed,
          sourceSpan,
        }
      } else {
        const pts = [chain[0][0], ...chain.map((c) => c[3])]
        g = path(back ? pts.reverse() : pts, { ...ink, closed, sourceSpan })
      }
      if (
        !closed &&
        (nodes.has(first) ||
          nodes.has(last) ||
          (g.arrow && (handles.has(first) || handles.has(last))))
      ) {
        const [from, to] = back ? [last, first] : [first, last]
        const box = (key: string) => sizes.get(key)
        if (box(from) || box(to)) {
          const cut = dockPath(g, box(from), box(to), 0.02)
          if (cut.points.length < 2) return
          g = { ...g, ...cut }
        }
        if ((!box(from) && from) || (!box(to) && to))
          g.dock = {
            from: box(from) ? undefined : from || undefined,
            to: box(to) ? undefined : to || undefined,
            pad: 8,
          }
      }
      emit(g, undefined, back, style)
    }
    // The angles library measures the two rays at the middle named vertex.
    // Coordinates are still y-up here. Convert to screen pixels only once.
    function pic(style: Options) {
      name()
      const spec = c.group()
      const match = /^(right angle|angle)\s*=\s*(.+)$/.exec(spec)
      if (!match) throw Error("Unsupported TikZ pic " + spec.slice(0, 60))
      const ids = unwrap(match[2]).split(/\s*--\s*/)
      if (ids.length !== 3 || ids.some((k) => !Object.hasOwn(coords, k)))
        throw Error("Expected three named angle vertices")
      const [a, b, d] = ids.map((k) => coords[k])
      const r = term(style.get("angle radius") ?? "5mm")
      const eccentricity = term(style.get("angle eccentricity") ?? ".6")
      const square = match[1] === "right angle"
      if (!(r > 0) || !dist(a, b) || !dist(b, d)) throw Error("Degenerate angle marker")
      const from = angle(sub(a, b)),
        to = angle(sub(d, b))
      const sweep = to - from + (to < from ? TAU : 0)
      const u = cis(from, r),
        v = cis(to, r)
      const points = square ? [add(b, u), add(add(b, u), v), add(b, v)] : arc(b, r, from, sweep)
      const ink = attrsFor(style, kind === "draw" || kind === "filldraw" ? "draw" : "path")
      // Separate the sector and its rim. Stroking the radii changes TikZ's
      // geometry and would also draw an extra pair of arrow shafts.
      if (ink.fill)
        emit(path([b, ...points], { ...ink, width: 0, closed: true, arrow: false, sourceSpan }))
      if (ink.width) emit(path(points, { ...ink, fill: undefined, sourceSpan }))
      const quote = [...style.keys()].find((k) => k.startsWith('"'))
      if (quote && !/^".*"$/.test(quote)) throw Error("Unsupported pic quote options")
      const body = quote?.slice(1, -1) ?? style.get("pic text")
      if (body) {
        const at = add(b, cis(from + sweep / 2, r * eccentricity * (square ? Math.SQRT2 : 1)))
        makeNode(at, unwrap(body), style, sourceSpan)
      }
    }
    if (kind === "pic") {
      pic(o)
      if (c.skip().rest) throw Error("Unexpected pic suffix")
      return
    }
    if (c.skip().rest.startsWith("node")) {
      c.expect("node")
      const attrs = style("node"),
        id = name()
      const q = c.eat("at") ? point() : matrix.o
      makeNode(q, c.group(), attrs, sourceSpan, id)
    }
    while (c.skip().rest) {
      if (c.eat("pic")) {
        pic(style("pic"))
        continue
      }
      current = point()
      startName = lastName
      const start = current,
        chain: Cubic[] = []
      let along: ((t: number) => XY) | undefined
      let closed = false,
        curved = false
      const line = (q: XY) => {
        if (dist(q, current)) chain.push(lineCubic(current, q))
        current = q
      }
      while (c.skip().rest) {
        if (c.eat("pic")) {
          pic(style("pic"))
          continue
        }
        const join = c.take(/^(?:--|\|-|-\||to\b|edge\b|\.\.)/)
        if (join && c.eat("cycle")) {
          closed = true
          lastName = startName
          break
        }
        const edge = join === "to" || join === "edge" ? style("edge") : o
        // Placement follows TikZ's segment parameter. The pen itself
        // continues to use physical arc length, independently of the labels.
        const notes: { body?: string; style: Options; id: string; at?: XY }[] = []
        while (true) {
          const coord = c.eat("coordinate")
          if (!coord && !c.eat("node")) break
          const attrs = style(coord ? "coordinate" : "node"),
            id = name()
          if (coord && !id) throw Error("Expected coordinate name")
          const at = !join && c.eat("at") ? point() : undefined
          notes.push({ style: attrs, id, at, body: coord ? undefined : c.group() })
        }
        if (join) {
          // An edge branches at the current point. Its endpoint, pen style
          // and control polygon do not become part of the enclosing path.
          const a = current,
            base = relative,
            from = lastName,
            offset = chain.length
          let arcEdge = false
          let corner: XY | undefined
          if (join === "..") {
            c.expect("controls")
            const first = point(),
              second = c.eat("and") ? point() : first
            c.expect("..")
            current = point()
            chain.push([a, first, second, current])
            curved = true
          } else {
            const loop = [...edge.keys()].find((k) => /^loop\b/.test(k))
            const b = loop && c.eat("()") ? a : point()
            if (join === "to" && wire?.(a, b, edge, coords, output(sourceSpan))) {
              stroke(chain.splice(0), curved, false, startName, from, o)
              startName = lastName
              curved = false
              current = b
              along = (t) => mix(a, b, t)
              for (const n of notes)
                if (n.body) makeNode(along(0.5), n.body, n.style, sourceSpan, n.id)
              continue
            }
            if (join === "|-") corner = elbow(matrix, a, b)
            if (join === "-|") corner = elbow(matrix, b, a)
            if (corner) line(corner)
            const left = edge.has("bend left"),
              right = edge.has("bend right")
            if (loop) {
              const t = loop.includes("right")
                ? 0
                : loop.includes("left")
                  ? Math.PI
                  : loop.includes("below")
                    ? -Math.PI / 2
                    : Math.PI / 2
              const k = 2.4 * (sizes.get(from)?.radius ?? 0.55) + 0.8
              chain.push([a, add(a, cis(t + 0.55, k)), add(a, cis(t - 0.55, k)), b])
              current = b
              arcEdge = true
            } else if (!corner && (left || right || edge.has("out") || edge.has("in"))) {
              // PGF's default control length is 0.3915 of the local chord.
              // Bend angles are relative to it. Explicit in/out are absolute.
              const d = localPoint({ ...matrix, o: a }, b)
              const rel = left || right
              const bend = rel
                ? degrees(
                    term(
                      edge.get(left ? "bend left" : "bend right") || edge.get("bend angle") || "30",
                    ),
                  ) * (left ? 1 : -1)
                : 0
              const handle = (p: XY, k: string, t: number) => {
                const length =
                  0.3915 *
                  norm(d) *
                  term(edge.get(k + " looseness") ?? edge.get("looseness") ?? "1")
                return add(p, vector(matrix, cis(t, length)))
              }
              chain.push([
                a,
                handle(a, "out", rel ? angle(d) + bend : degrees(term(edge.get("out") ?? "45"))),
                handle(
                  b,
                  "in",
                  rel ? angle(d) + Math.PI - bend : degrees(term(edge.get("in") ?? "135")),
                ),
                b,
              ])
              current = b
              arcEdge = true
            } else line(b)
          }
          const b = current,
            segment = chain.at(-1)
          along = corner
            ? (t) => (t <= 0.5 ? mix(a, corner, t * 2) : mix(corner, b, t * 2 - 1))
            : segment && segment[0] === a
              ? (t) => cubicAt(segment, t)
              : () => b
          if (join === "edge") {
            stroke(chain.splice(offset), arcEdge, false, from, lastName, edge)
            current = a
            relative = base
            lastName = from
          } else if (arcEdge) curved = true
        }
        // quotes library: to["$a$"] and edge["$a$" ', near end]. The
        // default "every edge quotes" style is auto, left of the direction.
        if (along && (join === "to" || join === "edge"))
          for (const key of edge.keys()) {
            if (!key.startsWith('"') || o.has(key)) continue
            const q = /^"([^"]*)"\s*([\s\S]*)$/.exec(key)
            if (!q) throw Error("Unsupported quote " + key.slice(0, 40))
            const extra = options(q[2].replace(/^'/, "swap,"), styles)
            const t = term(position(extra) ?? position(edge) ?? ".5")
            const d = sub(along(Math.min(1, t + 0.01)), along(Math.max(0, t - 0.01)))
            if (!normal(extra) && norm(d)) {
              const side = extra.has("swap") || extra.get("auto") === "right" ? -1 : 1
              const [nx, ny] = [-d[1] * side, d[0] * side]
              const k = Math.max(Math.abs(nx), Math.abs(ny)) * 0.38
              const where = [
                ny > k ? "above" : ny < -k ? "below" : "",
                nx > k ? "right" : nx < -k ? "left" : "",
              ]
              extra.set(where.filter(Boolean).join(" ") || "above", "")
            }
            makeNode(along(t), q[1], extra, sourceSpan)
          }
        for (const n of notes) {
          const t = position(n.style) ?? (join || n.style.has("midway") ? ".5" : undefined)
          const q = n.at ?? (along && t !== undefined ? along(term(t)) : current)
          if (n.body === undefined) coords[n.id] = q
          else makeNode(q, n.body, n.style, sourceSpan, n.id)
        }
        if (join || notes.length) continue
        along = undefined
        if (c.eat("rectangle")) {
          const a = current,
            b = point()
          line(elbow(matrix, b, a))
          line(b)
          line(elbow(matrix, a, b))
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
          // Dimensionless radii follow the x and y vectors, so a circle in a
          // tikz-3dplot frame is the projected ellipse in its xy plane.
          const ax = vector(matrix, xyz(matrix, x, 0)),
            ay = vector(matrix, xyz(matrix, 0, y))
          const rx = norm(ax),
            ry = norm(ay)
          const pts = arc([0, 0], 1).map(([u, v]) => add(current, add(scale(ax, u), scale(ay, v))))
          emit(
            path(pts, { ...attrs, closed: true, sourceSpan }),
            Math.abs(rx - ry) < 1e-10 * rx && Math.abs(dot(ax, ay)) < 1e-10 * rx * ry
              ? Circle(current, rx)
              : undefined,
          )
        } else if (c.eat("arc")) {
          const local = options(c.options())
          const args = local.size
            ? [local.get("start angle"), local.get("end angle"), local.get("radius")]
            : c.group("(").split(":")
          const a = degrees(term(args[0]!)),
            b = degrees(term(args[1]!)),
            r = term(args[2]!)
          const plane = (v: XY) => vector(matrix, xyz(matrix, v[0], v[1]))
          const center = sub(current, plane(cis(a, r)))
          if (Math.abs(b - a) > TAU * 20) throw Error("Excessive arc")
          for (const v of arc([0, 0], r, a, b - a).slice(1)) line(add(center, plane(v)))
          relative = current
        } else if (c.skip().rest.startsWith("(") || c.rest.startsWith("+")) break
        else throw Error("Unsupported TikZ operation " + c.rest.slice(0, 32))
      }
      if (curved && closed && dist(current, start)) line(start)
      stroke(chain, curved, closed, startName, lastName, o)
    }
    if (pathName) {
      let table = scope.named
      if (shared) {
        // A global definition supersedes shadowed local bindings as well.
        while (table !== global) {
          delete table[pathName]
          table = Object.getPrototypeOf(table)
        }
      }
      table[pathName] = { paths, matrix }
    }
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
  // tikz-3dplot camera macros set the pgfmath values \tdplotmaintheta,
  // \tdplotmainphi, \tdplotalpha, \tdplotbeta and \tdplotgamma used by the
  // tdplot_main_coords and tdplot_rotated_coords styles.
  function tdplot(c: Cursor, scope: Scope) {
    const name = c.take(/^\\tdplotset(?:maincoords|rotatedcoords|rotatedcoordsorigin)\b/)
    if (!name) return false
    if (name.endsWith("origin")) {
      const at = tikzCoordinate(c.group(), coords, vars, scope.matrix)
      vars.tdplotrotatedoriginx = at[0]
      vars.tdplotrotatedoriginy = at[1]
    } else
      for (const key of name.endsWith("maincoords")
        ? ["tdplotmaintheta", "tdplotmainphi"]
        : ["tdplotalpha", "tdplotbeta", "tdplotgamma"])
        vars[key] = term(c.group())
    c.eat(";")
    return true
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
      if (tdplot(c, scope)) continue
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
          read(
            new Cursor(raw),
            { ...scope, styles: new Map(scope.styles), named: Object.create(scope.named) },
            depth + 1,
            (pos) => original(pos + shifts.findLast(([at]) => at <= pos)![1]),
          )
        }
        continue
      }
      const kind = /^\\pic\b[^;]*\{braid\s*=/.test(c.rest)
        ? ""
        : c.take(/^\\(?:coordinate|node|draw|path|filldraw|fill|shadedraw|shade|pic)\b/).slice(1)
      if (!kind && dialect) {
        const span = { start: original(start), end: original(start) }
        dialect({
          c,
          span,
          coords,
          items,
          o: scope.style,
          num: term,
          at: (s) => tikzCoordinate(s, coords, vars, scope.matrix),
          stroke: (s) => {
            const i = items.length
            statement("draw", s, scope, span)
            const g = items.splice(i)
            if (!g.every((p) => p.kind === "path")) throw Error("Expected strand")
            return g as Path[]
          },
          base: (id, raw) => {
            if (--budget < 0) throw Error("TikZ expansion budget exceeded")
            statement("coordinate", "(" + id + ") at (" + raw + ")", scope, span)
          },
          emit: output(span),
        })
        if (c.i > start) {
          span.end = original(c.i)
          continue
        }
      }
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
    env = source.includes("\\begin{circuitikz}") ? "circuitikz" : "tikzpicture",
    tag = "\\begin{" + env + "}"
  const pos = source.indexOf(tag)
  let list = ""
  if (pos >= 0) {
    const stop = source.indexOf("\\end{" + env + "}", pos)
    if (stop < 0) throw Error("Missing end of tikzpicture")
    c.s = source.slice(0, stop)
    c.i = pos + tag.length
    list = c.options()
  } else if (source.includes("\\begin{document}")) {
    c.i = source.indexOf("\\begin{document}") + "\\begin{document}".length
    c.s = source.slice(0, source.indexOf("\\end{document}", c.i))
  }
  // Camera settings usually precede the picture in the preamble.
  if (pos > 0) {
    const head = new Cursor(source.slice(0, pos))
    for (const m of head.s.matchAll(/\\tdplotset(?:maincoords|rotatedcoords)\b/g)) {
      head.i = m.index!
      tdplot(head, { styles, named: global, matrix: identity, style: new Map() })
    }
  }
  const units = options(list)
  pixels = /^0?\.75bp$/.test(units.get("x") ?? "") && /^-0?\.75bp$/.test(units.get("y") ?? "")
  read(
    c,
    scoped(
      {
        styles,
        named: global,
        matrix: pixels ? { ...identity, y: [0, -1] } : identity,
        style: new Map(),
      },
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
